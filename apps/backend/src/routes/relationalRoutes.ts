import type {
  AggregationCategoryRow,
  EmbeddedOrder,
  FindMode,
  FindQueryParams,
  OrderStatus,
  TargetStep3Result
} from '@dbi/shared';
import { performance } from 'node:perf_hooks';
import type { FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import {
  aggregateCategories,
  countOrders,
  createOrder,
  deleteOrders,
  findOrders,
  getIndexNames,
  seedDatabase,
  setIndexes,
  updateOrders
} from '../repositories/relationalStore.js';

const ORDER_STATUSES: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const FIND_MODES: FindMode[] = ['all', 'filter', 'filter-projection', 'filter-projection-sort'];
const MAX_SEED_COUNT = 1_000_000;

function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && ORDER_STATUSES.includes(value as OrderStatus);
}

function isEmbeddedOrder(value: unknown): value is EmbeddedOrder {
  if (!value || typeof value !== 'object') return false;
  const order = value as Partial<EmbeddedOrder>;
  return Boolean(
    typeof order.orderNumber === 'string' && order.orderNumber.length > 0 && order.orderNumber.length <= 64 &&
    (typeof order.orderDate === 'string' || order.orderDate instanceof Date) &&
    !Number.isNaN(new Date(order.orderDate).getTime()) &&
    isOrderStatus(order.status) &&
    typeof order.shippingCity === 'string' &&
    Number.isSafeInteger(order.totalCents) && Number(order.totalCents) >= 0 &&
    order.customer && typeof order.customer.customerId === 'string' && order.customer.customerId.length > 0 &&
    typeof order.customer.email === 'string' && typeof order.customer.fullName === 'string' &&
    typeof order.customer.country === 'string' &&
    ['STANDARD', 'PRO', 'VIP'].includes(order.customer.tier) &&
    Array.isArray(order.items) && order.items.length > 0 && order.items.every((item) =>
      typeof item.productId === 'string' && item.productId.length > 0 &&
      typeof item.sku === 'string' && typeof item.name === 'string' && typeof item.category === 'string' &&
      Number.isSafeInteger(item.quantity) && item.quantity >= 1 &&
      Number.isSafeInteger(item.unitPriceCents) && item.unitPriceCents >= 0 &&
      Number.isSafeInteger(item.lineTotalCents) && item.lineTotalCents >= 0 &&
      Array.isArray(item.tags) && item.tags.every((tag) => typeof tag === 'string')
    )
  );
}

function validCount(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) >= 1 && Number(value) <= MAX_SEED_COUNT;
}

function durationSince(startedAt: number): number {
  return Number((performance.now() - startedAt).toFixed(3));
}

export async function runRelationalStep3(pool: Pool, scales: number[], indexEnabled: boolean): Promise<TargetStep3Result> {
  const indexes = await setIndexes(pool, indexEnabled);
  const writeScales = [];
  for (const scale of scales) {
    const seeded = await seedDatabase(pool, scale, true, 42);
    writeScales.push({ scale, durationMs: seeded.durationMs, docsPerSecond: seeded.docsPerSecond });
  }

  const find = (mode: FindMode) => findOrders(pool, {
    mode,
    status: 'PAID',
    country: 'AT',
    minTotalCents: 10000,
    limit: 100
  });
  const noFilter = await findOrders(pool, { mode: 'all', limit: 100 });
  const withFilter = await find('filter');
  const filterProjection = await find('filter-projection');
  const filterProjectionSort = await find('filter-projection-sort');

  const filteredUpdateStartedAt = performance.now();
  const filteredModifiedCount = await updateOrders(pool, true);
  const filteredUpdateDurationMs = durationSince(filteredUpdateStartedAt);
  const unfilteredUpdateStartedAt = performance.now();
  const unfilteredModifiedCount = await updateOrders(pool, false);
  const unfilteredUpdateDurationMs = durationSince(unfilteredUpdateStartedAt);
  const deleteStartedAt = performance.now();
  const deletedCount = await deleteOrders(pool, 'CANCELLED');
  const deleteDurationMs = durationSince(deleteStartedAt);

  const operationDurations = [
    ...writeScales.map((entry) => entry.durationMs),
    noFilter.durationMs,
    withFilter.durationMs,
    filterProjection.durationMs,
    filterProjectionSort.durationMs,
    filteredUpdateDurationMs,
    unfilteredUpdateDurationMs,
    deleteDurationMs
  ];
  const totalDurationMs = Number(operationDurations.reduce((total, duration) => total + duration, 0).toFixed(3));

  return {
    target: 'relational',
    available: true,
    indexesEnabled: indexes.length === 6,
    writeScales,
    finds: {
      noFilter: { operation: 'find-no-filter', durationMs: noFilter.durationMs, recordCount: noFilter.count },
      withFilter: { operation: 'find-with-filter', durationMs: withFilter.durationMs, recordCount: withFilter.count },
      filterProjection: {
        operation: 'find-filter-projection', durationMs: filterProjection.durationMs, recordCount: filterProjection.count
      },
      filterProjectionSort: {
        operation: 'find-filter-projection-sort',
        durationMs: filterProjectionSort.durationMs,
        recordCount: filterProjectionSort.count
      }
    },
    updates: {
      withFilter: {
        operation: 'update-with-filter', durationMs: filteredUpdateDurationMs, recordCount: filteredModifiedCount
      },
      withoutFilter: {
        operation: 'update-without-filter', durationMs: unfilteredUpdateDurationMs, recordCount: unfilteredModifiedCount
      }
    },
    deleteWithFilter: { operation: 'delete-with-filter', durationMs: deleteDurationMs, recordCount: deletedCount },
    totalDurationMs
  };
}

export async function registerRelationalRoutes(app: FastifyInstance, pool: Pool): Promise<void> {
  app.get('/api/relational/health', async () => {
    const [orderCount, indexes] = await Promise.all([countOrders(pool), getIndexNames(pool)]);
    return {
      ok: true,
      target: 'relational',
      engine: 'postgresql',
      indexesEnabled: indexes.length === 6,
      indexes,
      orderCount
    };
  });

  app.post<{
    Body: { count?: number; reset?: boolean; seed?: number };
  }>('/api/relational/seed', async (request, reply) => {
    const { count = 100, reset = true, seed = 42 } = request.body ?? {};
    if (!validCount(count) || typeof reset !== 'boolean' || !Number.isSafeInteger(seed)) {
      return reply.status(400).send({ error: `count must be an integer from 1 to ${MAX_SEED_COUNT}, reset a boolean, and seed an integer` });
    }
    const result = await seedDatabase(pool, count, reset, seed);
    return { target: 'relational', ...result };
  });

  app.post<{
    Body: { enabled?: boolean };
  }>('/api/relational/indexes', async (request, reply) => {
    if (typeof request.body?.enabled !== 'boolean') {
      return reply.status(400).send({ error: 'enabled must be a boolean' });
    }
    const startedAt = performance.now();
    const indexes = await setIndexes(pool, request.body.enabled);
    return {
      target: 'relational',
      indexesEnabled: indexes.length === 6,
      durationMs: durationSince(startedAt),
      indexes
    };
  });

  app.get<{
    Querystring: {
      mode?: FindMode;
      status?: OrderStatus;
      country?: string;
      minTotalCents?: string;
      limit?: string;
    };
  }>('/api/relational/crud/orders', async (request, reply) => {
    const { mode = 'all', status, country, minTotalCents, limit } = request.query;
    const minimum = minTotalCents === undefined ? undefined : Number(minTotalCents);
    const parsedLimit = limit === undefined ? undefined : Number(limit);
    if (
      !FIND_MODES.includes(mode) ||
      (status !== undefined && !isOrderStatus(status)) ||
      (minimum !== undefined && (!Number.isSafeInteger(minimum) || minimum < 0)) ||
      (parsedLimit !== undefined && (!Number.isSafeInteger(parsedLimit) || parsedLimit < 1))
    ) {
      return reply.status(400).send({ error: 'Invalid order query parameters' });
    }
    const params: FindQueryParams = { mode, status, country, minTotalCents: minimum, limit: parsedLimit };
    return { target: 'relational', ...await findOrders(pool, params) };
  });

  app.post<{ Body: unknown }>('/api/relational/crud/orders', async (request, reply) => {
    if (!isEmbeddedOrder(request.body)) {
      return reply.status(400).send({ error: 'Invalid order payload' });
    }
    const result = await createOrder(pool, request.body);
    return { target: 'relational', ...result };
  });

  app.patch<{ Body: { filtered?: boolean } }>('/api/relational/crud/orders', async (request, reply) => {
    if (typeof request.body?.filtered !== 'boolean') {
      return reply.status(400).send({ error: 'filtered must be a boolean' });
    }
    const startedAt = performance.now();
    const modifiedCount = await updateOrders(pool, request.body.filtered);
    return {
      target: 'relational',
      filtered: request.body.filtered,
      modifiedCount,
      durationMs: durationSince(startedAt)
    };
  });

  app.delete<{ Body: { status?: OrderStatus } }>('/api/relational/crud/orders', async (request, reply) => {
    const status = request.body?.status ?? 'CANCELLED';
    if (!isOrderStatus(status)) {
      return reply.status(400).send({ error: 'Invalid order status' });
    }
    const startedAt = performance.now();
    const deletedCount = await deleteOrders(pool, status);
    return { target: 'relational', deletedCount, durationMs: durationSince(startedAt) };
  });

  app.post<{
    Body: { scales?: number[]; indexEnabled?: boolean };
  }>('/api/relational/benchmarks/step3', async (request, reply) => {
    const { scales = [100, 1000, 100000], indexEnabled = true } = request.body ?? {};
    if (
      !Array.isArray(scales) || scales.length === 0 || !scales.every(validCount) ||
      typeof indexEnabled !== 'boolean'
    ) {
      return reply.status(400).send({ error: 'scales must contain positive integers and indexEnabled must be a boolean' });
    }
    return runRelationalStep3(pool, scales, indexEnabled);
  });

  app.get('/api/relational/benchmarks/aggregation', async () => {
    const startedAt = performance.now();
    const rows: AggregationCategoryRow[] = await aggregateCategories(pool);
    const durationMs = durationSince(startedAt);
    const indexes = await getIndexNames(pool);
    return {
      target: 'relational',
      indexesEnabled: indexes.length === 6,
      durationMs,
      rows
    };
  });
}