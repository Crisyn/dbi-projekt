import type { FastifyInstance } from 'fastify';
import { MongoServerError } from 'mongodb';
import type { EmbeddedOrder, FindMode, OrderStatus, TargetId } from '@dbi/shared';
import { ORDER_JSON_SCHEMA, buildViolationPayloads } from '../repositories/orderSchema.js';
import type { BenchmarkService } from '../services/benchmarkService.js';
import type { RelationalAdapter } from '../services/relationalAdapter.js';
import { schemaValidationService } from '../services/schemaValidationService.js';
import { getMongoTarget, isMongoTarget, mongoTargets } from '../services/targetRegistry.js';

const ALL_TARGETS: TargetId[] = [
  'mongo-embedded',
  'mongo-referencing',
  'mongo-validated',
  'mongo-cloud',
  'relational'
];

function isValidTarget(target: string): target is TargetId {
  return ALL_TARGETS.includes(target as TargetId);
}

export async function registerApiRoutes(
  app: FastifyInstance,
  relationalAdapter: RelationalAdapter,
  benchmarkService: BenchmarkService
): Promise<void> {
  app.get('/api/health', async () => {
    const statuses = await Promise.all([
      ...Object.values(mongoTargets).map((repo) => repo.getStatus()),
      relationalAdapter.getStatus()
    ]);
    return {
      ok: true,
      timestamp: new Date().toISOString(),
      targets: statuses
    };
  });

  app.post<{
    Params: { target: string };
    Body: { count?: number; reset?: boolean; seed?: number };
  }>('/api/targets/:target/seed', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    const count = Math.min(Math.max(Number(req.body?.count ?? 100), 1), 200000);
    const reset = req.body?.reset ?? true;
    const seed = req.body?.seed ?? 42;

    if (!isMongoTarget(target)) {
      return relationalAdapter.seed(count, reset, seed);
    }
    return getMongoTarget(target).seed(count, reset, seed);
  });

  app.post<{
    Params: { target: string };
    Body: { enabled: boolean };
  }>('/api/targets/:target/indexes', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    const enabled = Boolean(req.body?.enabled);
    if (!isMongoTarget(target)) {
      return relationalAdapter.setIndexes(enabled);
    }
    return getMongoTarget(target).setIndexes(enabled);
  });

  app.get<{
    Params: { target: string };
    Querystring: {
      mode?: FindMode;
      status?: OrderStatus;
      country?: string;
      minTotalCents?: string;
      limit?: string;
    };
  }>('/api/targets/:target/orders', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    const params = {
      mode: req.query.mode ?? 'all',
      status: req.query.status,
      country: req.query.country,
      minTotalCents: req.query.minTotalCents !== undefined ? Number(req.query.minTotalCents) : undefined,
      limit: req.query.limit !== undefined ? Number(req.query.limit) : 50
    };

    if (!isMongoTarget(target)) {
      return relationalAdapter.findOrders(params);
    }
    return getMongoTarget(target).findOrders(params);
  });

  app.post<{
    Params: { target: string };
    Body: EmbeddedOrder;
  }>('/api/targets/:target/orders', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    try {
      if (!isMongoTarget(target)) {
        return await relationalAdapter.createOrder(req.body);
      }
      return await getMongoTarget(target).createOrder(req.body);
    } catch (err) {
      if (err instanceof MongoServerError && err.code === 121) {
        return reply.status(400).send({
          error: 'DocumentValidationFailure',
          code: err.code,
          message: err.message
        });
      }
      throw err;
    }
  });

  app.patch<{
    Params: { target: string };
    Body: { filtered?: boolean };
  }>('/api/targets/:target/orders', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    const filtered = req.body?.filtered ?? true;
    if (!isMongoTarget(target)) {
      return relationalAdapter.updateOrders(filtered);
    }
    return getMongoTarget(target).updateOrders(filtered);
  });

  app.delete<{
    Params: { target: string };
    Querystring: { status?: OrderStatus };
  }>('/api/targets/:target/orders', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    const status = req.query.status ?? 'CANCELLED';
    if (!isMongoTarget(target)) {
      return relationalAdapter.deleteOrders(status);
    }
    return getMongoTarget(target).deleteOrders(status);
  });

  app.get<{ Params: { target: string } }>('/api/targets/:target/aggregation', async (req, reply) => {
    const { target } = req.params;
    if (!isValidTarget(target)) {
      return reply.status(400).send({ error: `Unknown target: ${target}` });
    }
    if (!isMongoTarget(target)) {
      return relationalAdapter.runAggregation();
    }
    return getMongoTarget(target).runAggregation();
  });

  app.get('/api/schema/definition', async () => {
    return {
      schema: ORDER_JSON_SCHEMA,
      violationCases: buildViolationPayloads()
    };
  });

  app.post<{ Body: { sampleSize?: number } }>('/api/schema/benchmark', async (req) => {
    const sampleSize = Math.min(Math.max(Number(req.body?.sampleSize ?? 500), 10), 10000);
    return schemaValidationService.runBenchmarkAndViolations(sampleSize);
  });

  app.post<{
    Body: {
      targets?: TargetId[];
      scales?: number[];
      indexEnabled?: boolean;
    };
  }>('/api/benchmarks/step3', async (req) => {
    const requestedTargets = req.body?.targets?.length ? req.body.targets : ['mongo-embedded'];
    const targets = requestedTargets.filter((t): t is TargetId => isValidTarget(t));
    const scales = req.body?.scales?.length ? req.body.scales : [100, 1000, 100000];
    const indexEnabled = Boolean(req.body?.indexEnabled);
    return benchmarkService.runStep3Suite(targets, scales, indexEnabled);
  });

  app.post<{ Body: { targets?: TargetId[] } }>('/api/benchmarks/aggregation', async (req) => {
    const requestedTargets = req.body?.targets?.length
      ? req.body.targets
      : ['mongo-embedded', 'mongo-referencing'];
    const targets = requestedTargets.filter((t): t is TargetId => isValidTarget(t));
    return {
      results: await benchmarkService.runAggregationComparison(targets)
    };
  });

  app.get<{ Querystring: { format?: string } }>('/api/benchmarks/history', async (req, reply) => {
    if (req.query.format === 'csv') {
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', 'attachment; filename="dbi-benchmark-history.csv"');
      return benchmarkService.exportHistoryCsv();
    }
    return { runs: benchmarkService.getHistory() };
  });

  app.delete('/api/benchmarks/history', async () => {
    benchmarkService.clearHistory();
    return { ok: true };
  });
}
