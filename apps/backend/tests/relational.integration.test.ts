import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { Pool } from 'pg';
import { config } from '../src/config.js';
import { buildApp } from '../src/app.js';

let baseUrl: string;

async function sendRequest(options: { method: string; url: string; payload?: unknown }) {
  const response = await fetch(`${baseUrl}${options.url}`, {
    method: options.method,
    ...(options.payload === undefined
      ? {}
      : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(options.payload) })
  });
  const body = await response.json();
  return { statusCode: response.status, json: () => body };
}

describe('Relational PostgreSQL API', () => {
  let app: FastifyInstance | undefined;
  let adminPool: Pool;
  let relationalPool: Pool;
  const schema = `relational_test_${process.pid}_${Date.now()}`;

  beforeAll(async () => {
    adminPool = new Pool({ connectionString: config.databaseUrl });
    await adminPool.query(`CREATE SCHEMA "${schema}"`);
    relationalPool = new Pool({
      connectionString: config.databaseUrl,
      options: `-c search_path=${schema}`
    });
    app = await buildApp(relationalPool);
    baseUrl = await app.listen({ port: 0, host: '127.0.0.1' });
  });

  afterAll(async () => {
    await app?.close();
    await adminPool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);
    await adminPool.end();
  });

  it('supports schema seeding, CRUD, indexes, aggregation, and Step 3 benchmarks', async () => {
    const health = await sendRequest({ method: 'GET', url: '/api/relational/health' });
    expect(health.statusCode).toBe(200);
    expect(health.json()).toMatchObject({ ok: true, target: 'relational', engine: 'postgresql', orderCount: 0 });
    expect(health.json().indexesEnabled).toBe(true);

    const seeded = await sendRequest({
      method: 'POST',
      url: '/api/relational/seed',
      payload: { count: 100, reset: true, seed: 42 }
    });
    expect(seeded.statusCode).toBe(200);
    expect(seeded.json().count).toBe(100);
    const rowCounts = await relationalPool.query<{
      customers: number;
      products: number;
      tags: number;
      product_tags: number;
      orders: number;
      order_items: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::integer FROM customers) AS customers,
         (SELECT COUNT(*)::integer FROM products) AS products,
         (SELECT COUNT(*)::integer FROM tags) AS tags,
         (SELECT COUNT(*)::integer FROM product_tags) AS product_tags,
         (SELECT COUNT(*)::integer FROM orders) AS orders,
         (SELECT COUNT(*)::integer FROM order_items) AS order_items`
    );
    expect(rowCounts.rows[0]).toMatchObject({ customers: 20, products: 30, tags: 20, orders: 100 });
    expect(rowCounts.rows[0].product_tags).toBeGreaterThan(30);
    expect(rowCounts.rows[0].order_items).toBeGreaterThanOrEqual(100);

    for (const mode of ['all', 'filter', 'filter-projection', 'filter-projection-sort'] as const) {
      const found = await sendRequest({
        method: 'GET',
        url: `/api/relational/crud/orders?mode=${mode}&status=PAID&country=AT&minTotalCents=10000&limit=10`
      });
      expect(found.statusCode).toBe(200);
      expect(found.json()).toMatchObject({ target: 'relational', mode });
      expect(found.json().items.length).toBeLessThanOrEqual(10);
      if (mode === 'all') {
        expect(found.json().items[0]).toHaveProperty('customer.email');
        expect(found.json().items[0]).toHaveProperty('items[0].productId');
      }
      if (mode === 'filter-projection-sort') {
        expect(found.json().items[0]).toHaveProperty('customer.fullName');
      }
    }

    const created = await sendRequest({
      method: 'POST',
      url: '/api/relational/crud/orders',
      payload: {
        orderNumber: 'ORD-UI-TEST-1',
        orderDate: '2026-02-01T00:00:00.000Z',
        status: 'SHIPPED',
        shippingCity: 'Vienna',
        totalCents: 14900,
        auditVersion: 1,
        customer: {
          customerId: 'cust-ui-test', email: 'relational.test@example.com', fullName: 'Relational Tester',
          country: 'AT', tier: 'PRO'
        },
        items: [{
          productId: 'prod-ui-test', sku: 'SKU-UI-TEST', name: 'Test Product', category: 'Office',
          quantity: 1, unitPriceCents: 14900, lineTotalCents: 14900, tags: ['Bestseller']
        }]
      }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json().order.orderNumber).toBe('ORD-UI-TEST-1');

    const reusedCustomer = await sendRequest({
      method: 'POST',
      url: '/api/relational/crud/orders',
      payload: {
        ...created.json().order,
        _id: 'ord-ui-test-2',
        orderNumber: 'ORD-UI-TEST-2',
        customer: { ...created.json().order.customer, customerId: 'cust-ui-test-alternate' }
      }
    });
    expect(reusedCustomer.statusCode).toBe(200);
    expect(reusedCustomer.json().order.customer.customerId).toBe('cust-ui-test');

    const filteredUpdate = await sendRequest({
      method: 'PATCH', url: '/api/relational/crud/orders', payload: { filtered: true }
    });
    expect(filteredUpdate.statusCode).toBe(200);
    expect(filteredUpdate.json().filtered).toBe(true);

    const allUpdate = await sendRequest({
      method: 'PATCH', url: '/api/relational/crud/orders', payload: { filtered: false }
    });
    expect(allUpdate.statusCode).toBe(200);
    expect(allUpdate.json().modifiedCount).toBe(102);

    const disabled = await sendRequest({
      method: 'POST', url: '/api/relational/indexes', payload: { enabled: false }
    });
    expect(disabled.statusCode).toBe(200);
    expect(disabled.json().indexesEnabled).toBe(false);
    expect(disabled.json().indexes).toEqual([]);

    const enabled = await sendRequest({
      method: 'POST', url: '/api/relational/indexes', payload: { enabled: true }
    });
    expect(enabled.statusCode).toBe(200);
    expect(enabled.json().indexesEnabled).toBe(true);
    expect(enabled.json().indexes).toHaveLength(6);

    const aggregation = await sendRequest({ method: 'GET', url: '/api/relational/benchmarks/aggregation' });
    expect(aggregation.statusCode).toBe(200);
    expect(aggregation.json().rows.length).toBeGreaterThan(0);
    expect(aggregation.json().rows[0]).toHaveProperty('totalRevenueCents');

    const deleted = await sendRequest({
      method: 'DELETE', url: '/api/relational/crud/orders', payload: { status: 'CANCELLED' }
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().deletedCount).toBe(20);

    const benchmark = await sendRequest({
      method: 'POST',
      url: '/api/relational/benchmarks/step3',
      payload: { scales: [10, 20], indexEnabled: true }
    });
    expect(benchmark.statusCode).toBe(200);
    expect(benchmark.json()).toMatchObject({ target: 'relational', available: true, indexesEnabled: true });
    expect(benchmark.json().writeScales.map((entry: { scale: number }) => entry.scale)).toEqual([10, 20]);
    expect(benchmark.json().finds).toHaveProperty('filterProjectionSort');
    expect(benchmark.json().updates.withoutFilter.recordCount).toBe(20);
    expect(benchmark.json().deleteWithFilter.recordCount).toBe(4);
  });

  it('rejects invalid input without running database mutations', async () => {
    const invalidSeed = await sendRequest({
      method: 'POST', url: '/api/relational/seed', payload: { count: -1 }
    });
    expect(invalidSeed.statusCode).toBe(400);

    const invalidFind = await sendRequest({
      method: 'GET', url: '/api/relational/crud/orders?mode=unknown'
    });
    expect(invalidFind.statusCode).toBe(400);

    const invalidOrder = await sendRequest({
      method: 'POST', url: '/api/relational/crud/orders', payload: { orderNumber: 'bad' }
    });
    expect(invalidOrder.statusCode).toBe(400);
  });

  it('serves relational operations through the shared backend target API', async () => {
    const seeded = await sendRequest({
      method: 'POST',
      url: '/api/targets/relational/seed',
      payload: { count: 10, reset: true, seed: 42 }
    });
    expect(seeded.statusCode).toBe(200);
    expect(seeded.json()).toMatchObject({ target: 'relational', count: 10 });

    const found = await sendRequest({
      method: 'GET',
      url: '/api/targets/relational/orders?mode=all&limit=5'
    });
    expect(found.statusCode).toBe(200);
    expect(found.json()).toMatchObject({ target: 'relational', mode: 'all', count: 5 });

    const created = await sendRequest({
      method: 'POST',
      url: '/api/targets/relational/orders',
      payload: {
        orderNumber: 'ORD-TARGET-API-TEST',
        orderDate: '2026-02-01T00:00:00.000Z',
        status: 'PENDING',
        shippingCity: 'Vienna',
        totalCents: 1000,
        customer: {
          customerId: 'cust-target-api-test',
          email: 'target.api.test@example.com',
          fullName: 'Target API Tester',
          country: 'AT',
          tier: 'STANDARD'
        },
        items: [{
          productId: 'prod-target-api-test',
          sku: 'SKU-TARGET-API-TEST',
          name: 'Target API Test Product',
          category: 'Office',
          quantity: 1,
          unitPriceCents: 1000,
          lineTotalCents: 1000,
          tags: ['Test']
        }]
      }
    });
    expect(created.statusCode).toBe(200);
    expect(created.json()).toMatchObject({ target: 'relational', order: { orderNumber: 'ORD-TARGET-API-TEST' } });

    const benchmark = await sendRequest({
      method: 'POST',
      url: '/api/benchmarks/step3',
      payload: { targets: ['relational'], scales: [10], indexEnabled: true }
    });
    expect(benchmark.statusCode).toBe(200);
    expect(benchmark.json().results[0]).toMatchObject({ target: 'relational', available: true });
  });
});