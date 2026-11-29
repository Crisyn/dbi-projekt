import type {
  AggregationBenchmarkResult,
  EmbeddedOrder,
  FindQueryParams,
  TargetStatus,
  TargetStep3Result
} from '@dbi/shared';
import { config } from '../config.js';
import type {
  DeleteResult,
  FindResult,
  IndexResult,
  SeedResult,
  UpdateResult
} from '../repositories/mongoTarget.js';

async function requestJson<T>(path: string, init?: RequestInit, timeoutMs = 15000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${config.relationalApiUrl}${path}`, {
      ...init,
      headers: {
        'content-type': 'application/json',
        ...(init?.headers ?? {})
      },
      signal: controller.signal
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Relational API ${res.status}: ${body || res.statusText}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export class RelationalAdapter {
  async getStatus(): Promise<TargetStatus> {
    try {
      const data = await requestJson<{
        ok: boolean;
        indexesEnabled?: boolean;
        orderCount?: number;
        indexes?: string[];
      }>('/health', undefined, 2500);
      return {
        target: 'relational',
        label: 'PostgreSQL Relational (Friend API)',
        configured: true,
        connected: Boolean(data.ok),
        indexesEnabled: Boolean(data.indexesEnabled),
        orderCount: data.orderCount ?? 0,
        indexNames: data.indexes ?? []
      };
    } catch (err) {
      return {
        target: 'relational',
        label: 'PostgreSQL Relational (Friend API)',
        configured: true,
        connected: false,
        indexesEnabled: false,
        orderCount: 0,
        indexNames: [],
        error: `Relational service unreachable at ${config.relationalApiUrl} (${err instanceof Error ? err.message : String(err)})`
      };
    }
  }

  seed(count: number, reset = true, seed = 42): Promise<SeedResult> {
    return requestJson<SeedResult>('/seed', {
      method: 'POST',
      body: JSON.stringify({ count, reset, seed })
    }, 300000);
  }

  setIndexes(enabled: boolean): Promise<IndexResult> {
    return requestJson<IndexResult>('/indexes', {
      method: 'POST',
      body: JSON.stringify({ enabled })
    }, 60000);
  }

  createOrder(order: EmbeddedOrder): Promise<{ durationMs: number; order: EmbeddedOrder }> {
    return requestJson<{ durationMs: number; order: EmbeddedOrder }>('/crud/orders', {
      method: 'POST',
      body: JSON.stringify(order)
    });
  }

  findOrders(params: FindQueryParams): Promise<FindResult> {
    const query = new URLSearchParams({ mode: params.mode });
    if (params.status) query.set('status', params.status);
    if (params.country) query.set('country', params.country);
    if (params.minTotalCents !== undefined) query.set('minTotalCents', String(params.minTotalCents));
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    return requestJson<FindResult>(`/crud/orders?${query.toString()}`);
  }

  updateOrders(filtered: boolean): Promise<UpdateResult> {
    return requestJson<UpdateResult>('/crud/orders', {
      method: 'PATCH',
      body: JSON.stringify({ filtered })
    });
  }

  deleteOrders(status: EmbeddedOrder['status'] = 'CANCELLED'): Promise<DeleteResult> {
    return requestJson<DeleteResult>('/crud/orders', {
      method: 'DELETE',
      body: JSON.stringify({ status })
    });
  }

  async runStep3(scales: number[], indexEnabled: boolean): Promise<TargetStep3Result> {
    try {
      return await requestJson<TargetStep3Result>(
        '/benchmarks/step3',
        {
          method: 'POST',
          body: JSON.stringify({ scales, indexEnabled })
        },
        600000
      );
    } catch (err) {
      return {
        target: 'relational',
        available: false,
        error: err instanceof Error ? err.message : String(err),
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
  }

  async runAggregation(): Promise<AggregationBenchmarkResult> {
    try {
      const data = await requestJson<{ durationMs: number; rows: AggregationBenchmarkResult['rows']; indexesEnabled?: boolean }>(
        '/benchmarks/aggregation'
      );
      return {
        target: 'relational',
        available: true,
        indexesEnabled: Boolean(data.indexesEnabled),
        durationMs: data.durationMs,
        rows: data.rows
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

export const relationalAdapter = new RelationalAdapter();
