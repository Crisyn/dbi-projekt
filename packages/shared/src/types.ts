export type TargetId =
  | 'mongo-embedded'
  | 'mongo-referencing'
  | 'mongo-validated'
  | 'mongo-cloud'
  | 'relational';

export type OrderStatus = 'PENDING' | 'PAID' | 'SHIPPED' | 'DELIVERED' | 'CANCELLED';
export type CustomerTier = 'STANDARD' | 'PRO' | 'VIP';
export type FindMode =
  | 'all'
  | 'filter'
  | 'filter-projection'
  | 'filter-projection-sort';

export interface CustomerRecord {
  id: string;
  email: string;
  fullName: string;
  country: string;
  tier: CustomerTier;
  createdAt: string;
}

export interface TagRecord {
  id: string;
  slug: string;
  label: string;
}

export interface ProductRecord {
  id: string;
  sku: string;
  name: string;
  category: string;
  unitPriceCents: number;
  stock: number;
  tagIds: string[];
}

export interface ProductTagLink {
  productId: string;
  tagId: string;
}

export interface EmbeddedOrderItem {
  productId: string;
  sku: string;
  name: string;
  category: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  tags: string[];
}

export interface EmbeddedOrder {
  _id?: string;
  orderNumber: string;
  orderDate: string | Date;
  status: OrderStatus;
  shippingCity: string;
  totalCents: number;
  auditVersion: number;
  customer: {
    customerId: string;
    email: string;
    fullName: string;
    country: string;
    tier: CustomerTier;
  };
  items: EmbeddedOrderItem[];
}

export interface RefOrderItem {
  productId: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface RefOrder {
  _id?: string;
  orderNumber: string;
  orderDate: string | Date;
  status: OrderStatus;
  shippingCity: string;
  totalCents: number;
  auditVersion: number;
  customerId: string;
  items: RefOrderItem[];
}

export interface RelationalOrderRow {
  id: string;
  orderNumber: string;
  customerId: string;
  status: OrderStatus;
  shippingCity: string;
  totalCents: number;
  orderDate: string;
  auditVersion: number;
}

export interface RelationalOrderItemRow {
  orderId: string;
  productId: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface NormalizedDataset {
  customers: CustomerRecord[];
  tags: TagRecord[];
  products: ProductRecord[];
  productTags: ProductTagLink[];
  orders: RelationalOrderRow[];
  orderItems: RelationalOrderItemRow[];
}

export interface FindQueryParams {
  mode: FindMode;
  status?: OrderStatus;
  country?: string;
  minTotalCents?: number;
  limit?: number;
}

export interface OperationTiming {
  operation: string;
  durationMs: number;
  recordCount: number;
  notes?: string;
}

export interface ScaleWriteTiming {
  scale: number;
  durationMs: number;
  docsPerSecond: number;
}

export interface TargetStep3Result {
  target: TargetId;
  available: boolean;
  error?: string;
  indexesEnabled: boolean;
  writeScales: ScaleWriteTiming[];
  finds: {
    noFilter: OperationTiming;
    withFilter: OperationTiming;
    filterProjection: OperationTiming;
    filterProjectionSort: OperationTiming;
  };
  updates: {
    withFilter: OperationTiming;
    withoutFilter: OperationTiming;
  };
  deleteWithFilter: OperationTiming;
  totalDurationMs: number;
}

export interface AggregationCategoryRow {
  category: string;
  totalRevenueCents: number;
  itemCount: number;
  totalUnitsSold: number;
  avgUnitPriceCents: number;
}

export interface AggregationBenchmarkResult {
  target: TargetId;
  available: boolean;
  error?: string;
  indexesEnabled: boolean;
  durationMs: number;
  rows: AggregationCategoryRow[];
}

export interface SchemaViolationCase {
  name: string;
  description: string;
  rejected: boolean;
  errorCode?: number | string;
  errorMessage?: string;
  durationMs: number;
}

export interface SchemaValidationBenchmarkResult {
  validatedInsertMs: number;
  unvalidatedInsertMs: number;
  overheadMs: number;
  overheadPercent: number;
  sampleSize: number;
  violationCases: SchemaViolationCase[];
}

export interface TargetStatus {
  target: TargetId;
  label: string;
  configured: boolean;
  connected: boolean;
  indexesEnabled: boolean;
  orderCount: number;
  indexNames: string[];
  error?: string;
}
