import type {
  CustomerRecord,
  CustomerTier,
  EmbeddedOrder,
  EmbeddedOrderItem,
  NormalizedDataset,
  OrderStatus,
  ProductRecord,
  ProductTagLink,
  RelationalOrderItemRow,
  RelationalOrderRow,
  TagRecord
} from './types.js';

const COUNTRIES = ['AT', 'DE', 'CH', 'US', 'UK', 'FR'] as const;
const CITIES: Record<string, string[]> = {
  AT: ['Vienna', 'Graz', 'Linz', 'Salzburg'],
  DE: ['Berlin', 'Munich', 'Hamburg', 'Cologne'],
  CH: ['Zurich', 'Basel', 'Geneva', 'Bern'],
  US: ['New York', 'Austin', 'Seattle', 'Chicago'],
  UK: ['London', 'Manchester', 'Bristol', 'Leeds'],
  FR: ['Paris', 'Lyon', 'Marseille', 'Nice']
};
const TIERS: CustomerTier[] = ['STANDARD', 'PRO', 'VIP'];
const STATUSES: OrderStatus[] = ['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED'];
const CATEGORIES = ['Electronics', 'Audio', 'Office', 'Home', 'Wearables', 'Gaming'] as const;
const TAG_LABELS = [
  'Bestseller',
  'Eco-Friendly',
  'Wireless',
  'USB-C',
  'Flagship',
  'Budget',
  'Compact',
  'Studio',
  'Ergonomic',
  'Waterproof',
  'Smart-Home',
  'Travel',
  'High-Speed',
  'Limited',
  'Pro-Grade',
  'Energy-Saver',
  'Bluetooth',
  'Noise-Canceling',
  'Modular',
  'Warranty-Plus'
] as const;

const FIRST_NAMES = ['Lukas', 'Anna', 'Maximilian', 'Sophie', 'Felix', 'Laura', 'Jonas', 'Mia', 'David', 'Elena'];
const LAST_NAMES = ['Huber', 'Gruber', 'Wagner', 'Bauer', 'Pichler', 'Moser', 'Mayer', 'Hofer', 'Steiner', 'Fuchs'];

/**
 * Mulberry32 deterministic PRNG so MongoDB and the Relational DB receive identical datasets.
 */
export function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(rng: () => number, list: readonly T[]): T {
  return list[Math.floor(rng() * list.length)];
}

export interface SeedCatalog {
  tags: TagRecord[];
  tagById: Map<string, TagRecord>;
  customers: CustomerRecord[];
  products: ProductRecord[];
  productTags: ProductTagLink[];
}

export function createSeedCatalog(orderCount: number, seed = 42): SeedCatalog {
  const rng = createPrng(seed);

  const tags: TagRecord[] = TAG_LABELS.map((label, idx) => ({
    id: `tag-${String(idx + 1).padStart(2, '0')}`,
    slug: label.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    label
  }));
  const tagById = new Map(tags.map((t) => [t.id, t]));

  const customerCount = Math.max(20, Math.min(500, Math.floor(orderCount / 5)));
  const customers: CustomerRecord[] = Array.from({ length: customerCount }, (_, i) => {
    const first = pick(rng, FIRST_NAMES);
    const last = pick(rng, LAST_NAMES);
    const country = pick(rng, COUNTRIES);
    return {
      id: `cust-${String(i + 1).padStart(5, '0')}`,
      email: `${first.toLowerCase()}.${last.toLowerCase()}.${i + 1}@example.com`,
      fullName: `${first} ${last}`,
      country,
      tier: pick(rng, TIERS),
      createdAt: new Date(Date.UTC(2025, 0, 1 + (i % 360))).toISOString()
    };
  });

  const productCount = Math.max(30, Math.min(500, Math.floor(orderCount / 4)));
  const productTags: ProductTagLink[] = [];
  const products: ProductRecord[] = Array.from({ length: productCount }, (_, i) => {
    const category = pick(rng, CATEGORIES);
    const numTags = 1 + Math.floor(rng() * 3);
    const chosenTagIds = new Set<string>();
    while (chosenTagIds.size < numTags) {
      chosenTagIds.add(pick(rng, tags).id);
    }
    const tagIds = Array.from(chosenTagIds);
    const id = `prod-${String(i + 1).padStart(5, '0')}`;
    for (const tagId of tagIds) {
      productTags.push({ productId: id, tagId });
    }
    return {
      id,
      sku: `SKU-${category.slice(0, 3).toUpperCase()}-${String(i + 1).padStart(4, '0')}`,
      name: `${category} Device #${i + 1}`,
      category,
      unitPriceCents: 1500 + Math.floor(rng() * 48500),
      stock: 10 + Math.floor(rng() * 500),
      tagIds
    };
  });

  return { tags, tagById, customers, products, productTags };
}

function buildOrderTuple(
  index: number,
  rng: () => number,
  catalog: SeedCatalog
): { embedded: EmbeddedOrder; relationalOrder: RelationalOrderRow; relationalItems: RelationalOrderItemRow[] } {
  const customer = pick(rng, catalog.customers);
  const status = STATUSES[index % STATUSES.length];
  const cities = CITIES[customer.country] ?? ['Vienna'];
  const shippingCity = pick(rng, cities);
  const itemCount = 1 + Math.floor(rng() * 3);

  const items: EmbeddedOrderItem[] = [];
  const relationalItems: RelationalOrderItemRow[] = [];
  const orderId = `ord-${String(index + 1).padStart(7, '0')}`;
  const orderNumber = `ORD-2026-${String(index + 1).padStart(7, '0')}`;
  let totalCents = 0;

  for (let j = 0; j < itemCount; j++) {
    const product = pick(rng, catalog.products);
    const quantity = 1 + Math.floor(rng() * 4);
    const lineTotalCents = product.unitPriceCents * quantity;
    totalCents += lineTotalCents;

    items.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      category: product.category,
      quantity,
      unitPriceCents: product.unitPriceCents,
      lineTotalCents,
      tags: product.tagIds.map((tid) => catalog.tagById.get(tid)?.label ?? tid)
    });

    relationalItems.push({
      orderId,
      productId: product.id,
      quantity,
      unitPriceCents: product.unitPriceCents,
      lineTotalCents
    });
  }

  const orderDate = new Date(Date.UTC(2026, 0, 1) + (index % 300) * 86400000 + Math.floor(rng() * 86400000));

  const embedded: EmbeddedOrder = {
    orderNumber,
    orderDate,
    status,
    shippingCity,
    totalCents,
    auditVersion: 1,
    customer: {
      customerId: customer.id,
      email: customer.email,
      fullName: customer.fullName,
      country: customer.country,
      tier: customer.tier
    },
    items
  };

  const relationalOrder: RelationalOrderRow = {
    id: orderId,
    orderNumber,
    customerId: customer.id,
    status,
    shippingCity,
    totalCents,
    orderDate: orderDate.toISOString(),
    auditVersion: 1
  };

  return { embedded, relationalOrder, relationalItems };
}

/**
 * Generates chunks of embedded orders for low-memory streaming inserts up to 100,000+ docs.
 */
export function* iterateEmbeddedOrderChunks(
  count: number,
  chunkSize = 2000,
  seed = 42
): Generator<EmbeddedOrder[]> {
  const catalog = createSeedCatalog(count, seed);
  const rng = createPrng(seed + 1009);
  let batch: EmbeddedOrder[] = [];

  for (let i = 0; i < count; i++) {
    const { embedded } = buildOrderTuple(i, rng, catalog);
    batch.push(embedded);
    if (batch.length >= chunkSize) {
      yield batch;
      batch = [];
    }
  }
  if (batch.length > 0) {
    yield batch;
  }
}

/**
 * Generates a complete normalized dataset (used by referencing MongoDB and Relational DB).
 */
export function generateNormalizedDataset(count: number, seed = 42): NormalizedDataset {
  const catalog = createSeedCatalog(count, seed);
  const rng = createPrng(seed + 1009);
  const orders: RelationalOrderRow[] = [];
  const orderItems: RelationalOrderItemRow[] = [];

  for (let i = 0; i < count; i++) {
    const { relationalOrder, relationalItems } = buildOrderTuple(i, rng, catalog);
    orders.push(relationalOrder);
    orderItems.push(...relationalItems);
  }

  return {
    customers: catalog.customers,
    tags: catalog.tags,
    products: catalog.products,
    productTags: catalog.productTags,
    orders,
    orderItems
  };
}
