import type {
  AggregationCategoryRow,
  EmbeddedOrder,
  FindQueryParams,
  TargetId,
  TargetStatus
} from '@dbi/shared';

export interface SeedResult {
  target: TargetId;
  count: number;
  durationMs: number;
  docsPerSecond: number;
}

export interface FindResult {
  target: TargetId;
  mode: FindQueryParams['mode'];
  durationMs: number;
  count: number;
  items: unknown[];
}

export interface UpdateResult {
  target: TargetId;
  filtered: boolean;
  modifiedCount: number;
  durationMs: number;
}

export interface DeleteResult {
  target: TargetId;
  deletedCount: number;
  durationMs: number;
}

export interface IndexResult {
  target: TargetId;
  indexesEnabled: boolean;
  durationMs: number;
  indexes: string[];
}

export interface AggregationResult {
  target: TargetId;
  indexesEnabled: boolean;
  durationMs: number;
  rows: AggregationCategoryRow[];
}

export interface PersistenceTarget {
  readonly targetId: TargetId;
  readonly label: string;
  getStatus(): Promise<TargetStatus>;
  seed(count: number, reset?: boolean, seed?: number): Promise<SeedResult>;
  createOrder(order: EmbeddedOrder): Promise<{ durationMs: number; order: EmbeddedOrder }>;
  findOrders(params: FindQueryParams): Promise<FindResult>;
  updateOrders(filtered: boolean): Promise<UpdateResult>;
  deleteOrders(status?: EmbeddedOrder['status']): Promise<DeleteResult>;
  setIndexes(enabled: boolean): Promise<IndexResult>;
  runAggregation(): Promise<AggregationResult>;
}
