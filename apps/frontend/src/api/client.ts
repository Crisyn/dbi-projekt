import type {
  AggregationBenchmarkResult,
  AggregationCategoryRow,
  EmbeddedOrder,
  FindMode,
  OrderStatus,
  SchemaValidationBenchmarkResult,
  TargetId,
  TargetStatus,
  TargetStep3Result
} from '@dbi/shared';

export interface BenchmarkRunRecord {
  id: string;
  createdAt: string;
  scales: number[];
  indexEnabled: boolean;
  results: TargetStep3Result[];
}

export interface SchemaDefinitionResponse {
  schema: Record<string, unknown>;
  violationCases: Array<{
    name: string;
    description: string;
    payload: Record<string, unknown>;
  }>;
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'content-type': 'application/json',
      ...(init?.headers ?? {})
    }
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) {
    const err = new Error(data.message || data.error || res.statusText) as Error & {
      status?: number;
      code?: number | string;
      payload?: unknown;
    };
    err.status = res.status;
    err.code = data.code;
    err.payload = data;
    throw err;
  }
  return data as T;
}

export const api = {
  getHealth(): Promise<{ ok: boolean; timestamp: string; targets: TargetStatus[] }> {
    return apiFetch('/api/health');
  },

  seedTarget(target: TargetId, count: number, reset = true): Promise<{
    target: TargetId;
    count: number;
    durationMs: number;
    docsPerSecond: number;
  }> {
    return apiFetch(`/api/targets/${target}/seed`, {
      method: 'POST',
      body: JSON.stringify({ count, reset, seed: 42 })
    });
  },

  setIndexes(target: TargetId, enabled: boolean): Promise<{
    target: TargetId;
    indexesEnabled: boolean;
    durationMs: number;
    indexes: string[];
  }> {
    return apiFetch(`/api/targets/${target}/indexes`, {
      method: 'POST',
      body: JSON.stringify({ enabled })
    });
  },

  findOrders(
    target: TargetId,
    params: {
      mode: FindMode;
      status?: OrderStatus;
      country?: string;
      minTotalCents?: number;
      limit?: number;
    }
  ): Promise<{
    target: TargetId;
    mode: FindMode;
    durationMs: number;
    count: number;
    items: Record<string, unknown>[];
  }> {
    const query = new URLSearchParams({ mode: params.mode });
    if (params.status) query.set('status', params.status);
    if (params.country) query.set('country', params.country);
    if (params.minTotalCents !== undefined) query.set('minTotalCents', String(params.minTotalCents));
    if (params.limit !== undefined) query.set('limit', String(params.limit));
    return apiFetch(`/api/targets/${target}/orders?${query.toString()}`);
  },

  createOrder(
    target: TargetId,
    order: EmbeddedOrder | Record<string, unknown>
  ): Promise<{ durationMs: number; order: EmbeddedOrder }> {
    return apiFetch(`/api/targets/${target}/orders`, {
      method: 'POST',
      body: JSON.stringify(order)
    });
  },

  updateOrders(target: TargetId, filtered: boolean): Promise<{
    target: TargetId;
    filtered: boolean;
    modifiedCount: number;
    durationMs: number;
  }> {
    return apiFetch(`/api/targets/${target}/orders`, {
      method: 'PATCH',
      body: JSON.stringify({ filtered })
    });
  },

  deleteOrders(target: TargetId, status: OrderStatus = 'CANCELLED'): Promise<{
    target: TargetId;
    deletedCount: number;
    durationMs: number;
  }> {
    return apiFetch(`/api/targets/${target}/orders?status=${status}`, {
      method: 'DELETE',
      body: JSON.stringify({})
    });
  },

  runAggregation(target: TargetId): Promise<{
    target: TargetId;
    indexesEnabled: boolean;
    durationMs: number;
    rows: AggregationCategoryRow[];
  }> {
    return apiFetch(`/api/targets/${target}/aggregation`);
  },

  getSchemaDefinition(): Promise<SchemaDefinitionResponse> {
    return apiFetch('/api/schema/definition');
  },

  runSchemaBenchmark(sampleSize = 500): Promise<SchemaValidationBenchmarkResult> {
    return apiFetch('/api/schema/benchmark', {
      method: 'POST',
      body: JSON.stringify({ sampleSize })
    });
  },

  runStep3(targets: TargetId[], scales: number[], indexEnabled: boolean): Promise<BenchmarkRunRecord> {
    return apiFetch('/api/benchmarks/step3', {
      method: 'POST',
      body: JSON.stringify({ targets, scales, indexEnabled })
    });
  },

  runAggregationComparison(targets: TargetId[]): Promise<{ results: AggregationBenchmarkResult[] }> {
    return apiFetch('/api/benchmarks/aggregation', {
      method: 'POST',
      body: JSON.stringify({ targets })
    });
  },

  getBenchmarkHistory(): Promise<{ runs: BenchmarkRunRecord[] }> {
    return apiFetch('/api/benchmarks/history');
  }
};
