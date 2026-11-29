import type { Pool, PoolClient } from 'pg';
import { Pool as PgPool } from 'pg';
import { config } from '../config.js';

export const SECONDARY_INDEXES = [
  { name: 'idx_orders_status_total', sql: 'CREATE INDEX IF NOT EXISTS idx_orders_status_total ON orders (status, total_cents DESC, order_date DESC)' },
  { name: 'idx_orders_customer_id', sql: 'CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders (customer_id)' },
  { name: 'idx_customers_country', sql: 'CREATE INDEX IF NOT EXISTS idx_customers_country ON customers (country)' },
  { name: 'idx_order_items_order', sql: 'CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items (order_id)' },
  { name: 'idx_order_items_product', sql: 'CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id)' },
  { name: 'idx_products_category', sql: 'CREATE INDEX IF NOT EXISTS idx_products_category ON products (category)' }
] as const;

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS customers (
  id VARCHAR(64) PRIMARY KEY,
  email VARCHAR(255) NOT NULL UNIQUE,
  full_name VARCHAR(255) NOT NULL,
  country VARCHAR(16) NOT NULL,
  tier VARCHAR(16) NOT NULL CHECK (tier IN ('STANDARD', 'PRO', 'VIP')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id VARCHAR(64) PRIMARY KEY,
  sku VARCHAR(64) NOT NULL UNIQUE,
  name VARCHAR(255) NOT NULL,
  category VARCHAR(64) NOT NULL,
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  stock INTEGER NOT NULL CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS tags (
  id VARCHAR(64) PRIMARY KEY,
  slug VARCHAR(64) NOT NULL UNIQUE,
  label VARCHAR(128) NOT NULL
);

CREATE TABLE IF NOT EXISTS product_tags (
  product_id VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  tag_id VARCHAR(64) NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, tag_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id VARCHAR(64) PRIMARY KEY,
  order_number VARCHAR(64) NOT NULL UNIQUE,
  customer_id VARCHAR(64) NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status VARCHAR(16) NOT NULL CHECK (status IN ('PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
  shipping_city VARCHAR(128) NOT NULL,
  total_cents INTEGER NOT NULL CHECK (total_cents >= 0),
  order_date TIMESTAMPTZ NOT NULL,
  audit_version INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS order_items (
  id SERIAL PRIMARY KEY,
  order_id VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity INTEGER NOT NULL CHECK (quantity >= 1),
  unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents INTEGER NOT NULL CHECK (line_total_cents >= 0)
);
`;

export function createPool(connectionString = config.databaseUrl): Pool {
  return new PgPool({ connectionString });
}

export async function ensureSchema(pool: Pool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query(SCHEMA_SQL);
    for (const index of SECONDARY_INDEXES) {
      await client.query(index.sql);
    }
  } finally {
    client.release();
  }
}

export async function getSecondaryIndexNames(client: Pool | PoolClient): Promise<string[]> {
  const names = SECONDARY_INDEXES.map((index) => index.name);
  const result = await client.query<{ indexname: string }>(
    'SELECT indexname FROM pg_indexes WHERE schemaname = current_schema() AND indexname = ANY($1::text[])',
    [names]
  );
  return result.rows.map((row) => row.indexname).sort();
}

export async function setSecondaryIndexes(client: Pool | PoolClient, enabled: boolean): Promise<string[]> {
  for (const index of SECONDARY_INDEXES) {
    if (enabled) {
      await client.query(index.sql);
    } else {
      await client.query(`DROP INDEX IF EXISTS ${index.name}`);
    }
  }
  return getSecondaryIndexNames(client);
}