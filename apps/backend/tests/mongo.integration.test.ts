import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { buildValidSampleOrder } from '../src/repositories/orderSchema.js';

describe('DBI MongoDB & Benchmark API Integration Tests', () => {
  let app: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('reports health for all targets', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.ok).toBe(true);
    const embedded = body.targets.find((t: { target: string }) => t.target === 'mongo-embedded');
    const referencing = body.targets.find((t: { target: string }) => t.target === 'mongo-referencing');
    const validated = body.targets.find((t: { target: string }) => t.target === 'mongo-validated');
    expect(embedded.connected).toBe(true);
    expect(referencing.connected).toBe(true);
    expect(validated.connected).toBe(true);
  });

  it.each(['mongo-embedded', 'mongo-referencing'] as const)(
    'executes seed, 4 finds, 2 updates, 1 delete, and aggregation on %s',
    async (target) => {
      const seedRes = await app.inject({
        method: 'POST',
        url: `/api/targets/${target}/seed`,
        payload: { count: 100, reset: true, seed: 42 }
      });
      expect(seedRes.statusCode).toBe(200);
      expect(seedRes.json().count).toBe(100);

      for (const mode of ['all', 'filter', 'filter-projection', 'filter-projection-sort'] as const) {
        const findRes = await app.inject({
          method: 'GET',
          url: `/api/targets/${target}/orders?mode=${mode}&status=PAID&country=AT&minTotalCents=10000&limit=50`
        });
        expect(findRes.statusCode).toBe(200);
        const body = findRes.json();
        expect(body.mode).toBe(mode);
        expect(body.durationMs).toBeGreaterThanOrEqual(0);
        expect(Array.isArray(body.items)).toBe(true);
      }

      const updFiltered = await app.inject({
        method: 'PATCH',
        url: `/api/targets/${target}/orders`,
        payload: { filtered: true }
      });
      expect(updFiltered.statusCode).toBe(200);
      expect(updFiltered.json().filtered).toBe(true);

      const updAll = await app.inject({
        method: 'PATCH',
        url: `/api/targets/${target}/orders`,
        payload: { filtered: false }
      });
      expect(updAll.statusCode).toBe(200);
      expect(updAll.json().modifiedCount).toBeGreaterThan(0);

      const delRes = await app.inject({
        method: 'DELETE',
        url: `/api/targets/${target}/orders?status=CANCELLED`
      });
      expect(delRes.statusCode).toBe(200);
      expect(delRes.json().deletedCount).toBe(20);

      const aggRes = await app.inject({
        method: 'GET',
        url: `/api/targets/${target}/aggregation`
      });
      expect(aggRes.statusCode).toBe(200);
      expect(aggRes.json().rows.length).toBeGreaterThan(0);
    }
  );

  it('toggles indexes on and off on mongo-embedded', async () => {
    const enableRes = await app.inject({
      method: 'POST',
      url: '/api/targets/mongo-embedded/indexes',
      payload: { enabled: true }
    });
    expect(enableRes.statusCode).toBe(200);
    expect(enableRes.json().indexesEnabled).toBe(true);
    expect(enableRes.json().indexes.length).toBeGreaterThanOrEqual(3);

    const disableRes = await app.inject({
      method: 'POST',
      url: '/api/targets/mongo-embedded/indexes',
      payload: { enabled: false }
    });
    expect(disableRes.statusCode).toBe(200);
    expect(disableRes.json().indexesEnabled).toBe(false);
    expect(disableRes.json().indexes).toEqual([]);
  });

  it('enforces JSON Schema validation and rejects all 5 violation cases with error code 121', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/targets/mongo-validated/seed',
      payload: { count: 25, reset: true, seed: 42 }
    });

    const validOrder = buildValidSampleOrder(999001);
    const okInsert = await app.inject({
      method: 'POST',
      url: '/api/targets/mongo-validated/orders',
      payload: validOrder
    });
    expect(okInsert.statusCode).toBe(200);

    const invalidInsert = await app.inject({
      method: 'POST',
      url: '/api/targets/mongo-validated/orders',
      payload: { ...validOrder, orderNumber: 'ORD-BAD-1', status: 'INVALID_STATUS' }
    });
    expect(invalidInsert.statusCode).toBe(400);
    expect(invalidInsert.json().code).toBe(121);

    const benchRes = await app.inject({
      method: 'POST',
      url: '/api/schema/benchmark',
      payload: { sampleSize: 100 }
    });
    expect(benchRes.statusCode).toBe(200);
    const bench = benchRes.json();
    expect(bench.violationCases).toHaveLength(5);
    for (const c of bench.violationCases) {
      expect(c.rejected).toBe(true);
      expect(c.errorCode).toBe(121);
    }
  });

  it('runs Step 3 benchmark suite across Embedded and Referencing and exports CSV history', async () => {
    const step3Res = await app.inject({
      method: 'POST',
      url: '/api/benchmarks/step3',
      payload: {
        targets: ['mongo-embedded', 'mongo-referencing'],
        scales: [100, 1000],
        indexEnabled: true
      }
    });
    expect(step3Res.statusCode).toBe(200);
    const run = step3Res.json();
    expect(run.results).toHaveLength(2);
    for (const res of run.results) {
      expect(res.available).toBe(true);
      expect(res.writeScales).toHaveLength(2);
      expect(res.finds.noFilter.durationMs).toBeGreaterThanOrEqual(0);
    }

    const csvRes = await app.inject({
      method: 'GET',
      url: '/api/benchmarks/history?format=csv'
    });
    expect(csvRes.statusCode).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.body).toContain('mongo-embedded');
    expect(csvRes.body).toContain('mongo-referencing');
  });
});
