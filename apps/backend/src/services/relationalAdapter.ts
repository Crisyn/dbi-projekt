import type {
  AggregationBenchmarkResult,
  EmbeddedOrder,
  FindQueryParams,
  OrderStatus,
  TargetStatus,
  TargetStep3Result
} from '@dbi/shared';
import { performance } from 'node:perf_hooks';
import type { Pool } from 'pg';
import type {
  DeleteResult,
  FindResult,
  IndexResult,
  SeedResult,
  UpdateResult
} from '../repositories/mongoTarget.js';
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
import { runRelationalStep3 } from '../routes/relationalRoutes.js';

function durationSince(startedAt: number): number {
  return Number((performance.now() - startedAt).toFixed(3));
}

function unavailableStep3(indexEnabled: boolean, error: unknown): TargetStep3Result {
  return {
    target: 'relational',
    available: false,
    error: error instanceof Error ? error.message : String(error),
    indexesEnabled: indexEnabled,
    writeScales: [],
    finds: {
      noFilter: { operation: 'find-no-filter', durationMs: 0, recordCount: 0 },
      withFilter: { operation: 'find-with-filter', durationMs: 0, recordCount: 0 },
      filterProjection: { operation: 'find-filter-projection', durationMs: 0, recordCount: 0 },
      filterProjectionSort: { operation: 'find-filter-projection-sort', durationMs: 0, recordCount: 0 }
    },
    updates: {
      withFilter: { operation: 'update-with-filter', durationMs: 0, recordCount: 0 },
      withoutFilter: { operation: 'update-without-filter', durationMs: 0, recordCount: 0 }
    },
    deleteWithFilter: { operation: 'delete-with-filter', durationMs: 0, recordCount: 0 },
    totalDurationMs: 0
  };
}

export class RelationalAdapter {
  constructor(private readonly pool: Pool) {}

  async getStatus(): Promise<TargetStatus> {
    try {
      const [orderCount, indexes] = await Promise.all([countOrders(this.pool), getIndexNames(this.pool)]);
      return {
        target: 'relational',
        label: 'PostgreSQL Relational',
        configured: true,
        connected: true,
        indexesEnabled: indexes.length === 6,
        orderCount,
        indexNames: indexes
      };
    } catch (err) {
      return {
        target: 'relational',
        label: 'PostgreSQL Relational',
        configured: true,
        connected: false,
        indexesEnabled: false,
        orderCount: 0,
        indexNames: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async seed(count: number, reset = true, seed = 42): Promise<SeedResult> {
    return { target: 'relational', ...await seedDatabase(this.pool, count, reset, seed) };
  }

  async setIndexes(enabled: boolean): Promise<IndexResult> {
    const startedAt = performance.now();
    const indexes = await setIndexes(this.pool, enabled);
    return {
      target: 'relational',
      indexesEnabled: indexes.length === 6,
      durationMs: durationSince(startedAt),
      indexes
    };
  }

  async createOrder(order: EmbeddedOrder): Promise<{ target: 'relational'; durationMs: number; order: EmbeddedOrder }> {
    return { target: 'relational', ...await createOrder(this.pool, order) };
  }

  async findOrders(params: FindQueryParams): Promise<FindResult> {
    return { target: 'relational', ...await findOrders(this.pool, params) };
  }

  async updateOrders(filtered: boolean): Promise<UpdateResult> {
    const startedAt = performance.now();
    const modifiedCount = await updateOrders(this.pool, filtered);
    return { target: 'relational', filtered, modifiedCount, durationMs: durationSince(startedAt) };
  }

  async deleteOrders(status: OrderStatus = 'CANCELLED'): Promise<DeleteResult> {
    const startedAt = performance.now();
    const deletedCount = await deleteOrders(this.pool, status);
    return { target: 'relational', deletedCount, durationMs: durationSince(startedAt) };
  }

  async runStep3(scales: number[], indexEnabled: boolean): Promise<TargetStep3Result> {
    try {
      return await runRelationalStep3(this.pool, scales, indexEnabled);
    } catch (err) {
      return unavailableStep3(indexEnabled, err);
    }
  }

  async runAggregation(): Promise<AggregationBenchmarkResult> {
    try {
      const startedAt = performance.now();
      const [rows, indexes] = await Promise.all([aggregateCategories(this.pool), getIndexNames(this.pool)]);
      return {
        target: 'relational',
        available: true,
        indexesEnabled: indexes.length === 6,
        durationMs: durationSince(startedAt),
        rows
      };
    } catch (err) {
      return {
        target: 'relational',
        available: false,
        error: err instanceof Error ? err.message : String(err),
        indexesEnabled: false,
        durationMs: 0,
        rows: []
      };
    }
  }
}
