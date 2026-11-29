import { randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import type {
  AggregationCategoryRow,
  EmbeddedOrder,
  FindMode,
  FindQueryParams,
  NormalizedDataset,
  OrderStatus
} from '@dbi/shared';
import { generateNormalizedDataset } from '@dbi/shared';
import type { Pool, PoolClient } from 'pg';
import { getSecondaryIndexNames, setSecondaryIndexes } from '../db/relationalDatabase.js';

export interface FindResult {
  mode: FindMode;
  durationMs: number;
  count: number;
  items: Record<string, unknown>[];
}

export interface SeedResult {
  count: number;
  durationMs: number;
  docsPerSecond: number;
}

async function insertRows(
  client: PoolClient,
  table: string,
  columns: string[],
  rows: unknown[][],
  chunkSize = 1000
): Promise<void> {
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const chunk = rows.slice(offset, offset + chunkSize);
    const values: unknown[] = [];
    const placeholders = chunk.map((row) => {
      const rowPlaceholders = row.map((value) => {
        values.push(value);
        return `$${values.length}`;
      });
      return `(${rowPlaceholders.join(', ')})`;
    });
    await client.query(
      `INSERT INTO ${table} (${columns.join(', ')}) VALUES ${placeholders.join(', ')}`,
      values
    );
  }
}

function normalizedRows(dataset: NormalizedDataset): Array<[string, string[], unknown[][]]> {
  return [
    [
      'customers',
      ['id', 'email', 'full_name', 'country', 'tier', 'created_at'],
      dataset.customers.map((row) => [row.id, row.email, row.fullName, row.country, row.tier, row.createdAt])
    ],
    ['tags', ['id', 'slug', 'label'], dataset.tags.map((row) => [row.id, row.slug, row.label])],
    [
      'products',
      ['id', 'sku', 'name', 'category', 'unit_price_cents', 'stock'],
      dataset.products.map((row) => [row.id, row.sku, row.name, row.category, row.unitPriceCents, row.stock])
    ],
    [
      'product_tags',
      ['product_id', 'tag_id'],
      dataset.productTags.map((row) => [row.productId, row.tagId])
    ],
    [
      'orders',
      ['id', 'order_number', 'customer_id', 'status', 'shipping_city', 'total_cents', 'order_date', 'audit_version'],
      dataset.orders.map((row) => [
        row.id,
        row.orderNumber,
        row.customerId,
        row.status,
        row.shippingCity,
        row.totalCents,
        row.orderDate,
        row.auditVersion
      ])
    ],
    [
      'order_items',
      ['order_id', 'product_id', 'quantity', 'unit_price_cents', 'line_total_cents'],
      dataset.orderItems.map((row) => [
        row.orderId,
        row.productId,
        row.quantity,
        row.unitPriceCents,
        row.lineTotalCents
      ])
    ]
  ];
}

export async function countOrders(pool: Pool): Promise<number> {
  const result = await pool.query<{ count: string }>('SELECT COUNT(*)::text AS count FROM orders');
  return Number(result.rows[0]?.count ?? 0);
}

export async function seedDatabase(pool: Pool, count: number, reset: boolean, seed: number): Promise<SeedResult> {
  const dataset = generateNormalizedDataset(count, seed);
  const client = await pool.connect();
  const startedAt = performance.now();
  try {
    await client.query('BEGIN');
    if (reset) {
      await client.query(
        'TRUNCATE TABLE order_items, orders, product_tags, products, tags, customers RESTART IDENTITY CASCADE'
      );
    }
    for (const [table, columns, rows] of normalizedRows(dataset)) {
      await insertRows(client, table, columns, rows);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  const durationMs = Number((performance.now() - startedAt).toFixed(3));
  return {
    count,
    durationMs,
    docsPerSecond: durationMs > 0 ? Number(((count / durationMs) * 1000).toFixed(1)) : count
  };
}

export async function findOrders(pool: Pool, params: FindQueryParams): Promise<FindResult> {
  const startedAt = performance.now();
  const values: unknown[] = [];
  const where: string[] = [];
  if (params.mode !== 'all') {
    values.push(params.status ?? 'PAID');
    where.push(`o.status = $${values.length}`);
    values.push(params.country ?? 'AT');
    where.push(`c.country = $${values.length}`);
    values.push(params.minTotalCents ?? 10000);
    where.push(`o.total_cents >= $${values.length}`);
  }

  const projection = params.mode === 'filter-projection' || params.mode === 'filter-projection-sort';
  const select = projection
    ? `o.id AS "_id", o.order_number AS "orderNumber", o.status,
       o.total_cents AS "totalCents", o.order_date AS "orderDate",
       json_build_object('fullName', c.full_name) AS customer`
    : `o.id AS "_id", o.order_number AS "orderNumber", o.order_date AS "orderDate",
       o.status, o.shipping_city AS "shippingCity", o.total_cents AS "totalCents",
       o.audit_version AS "auditVersion",
       json_build_object(
         'customerId', c.id,
         'email', c.email,
         'fullName', c.full_name,
         'country', c.country,
         'tier', c.tier
       ) AS customer,
       COALESCE((
         SELECT json_agg(json_build_object(
           'productId', p.id,
           'sku', p.sku,
           'name', p.name,
           'category', p.category,
           'quantity', oi.quantity,
           'unitPriceCents', oi.unit_price_cents,
           'lineTotalCents', oi.line_total_cents,
           'tags', COALESCE((
             SELECT json_agg(t.label ORDER BY t.label)
             FROM product_tags pt
             JOIN tags t ON t.id = pt.tag_id
             WHERE pt.product_id = p.id
           ), '[]'::json)
         ))
         FROM order_items oi
         JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id = o.id
       ), '[]'::json) AS items`;

  values.push(Math.min(Math.max(params.limit ?? 100, 1), 1000));
  const orderBy = params.mode === 'filter-projection-sort'
    ? 'ORDER BY o.total_cents DESC, o.order_date DESC'
    : '';
  const result = await pool.query<Record<string, unknown>>(
    `SELECT ${select}
     FROM orders o
     JOIN customers c ON c.id = o.customer_id
     ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
     ${orderBy}
     LIMIT $${values.length}`,
    values
  );
  const items = result.rows.map((row) => ({
    ...row,
    orderDate: row.orderDate instanceof Date ? row.orderDate.toISOString() : row.orderDate
  }));
  return {
    mode: params.mode,
    durationMs: Number((performance.now() - startedAt).toFixed(3)),
    count: items.length,
    items
  };
}

function tagSlug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64);
}

export async function createOrder(pool: Pool, order: EmbeddedOrder): Promise<{ order: EmbeddedOrder; durationMs: number }> {
  const client = await pool.connect();
  const id = order._id ?? `ord-ui-${randomUUID()}`;
  const orderDate = order.orderDate instanceof Date ? order.orderDate : new Date(order.orderDate);
  const startedAt = performance.now();
  let normalizedOrder = order;
  try {
    await client.query('BEGIN');
    const existingCustomer = await client.query<{ id: string }>(
      'SELECT id FROM customers WHERE email = $1 OR id = $2 ORDER BY (email = $1) DESC LIMIT 1',
      [order.customer.email, order.customer.customerId]
    );
    const customerId = existingCustomer.rows[0]?.id ?? order.customer.customerId;
    normalizedOrder = {
      ...order,
      customer: { ...order.customer, customerId }
    };
    await client.query(
      `INSERT INTO customers (id, email, full_name, country, tier)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (id) DO UPDATE SET
         email = EXCLUDED.email, full_name = EXCLUDED.full_name,
         country = EXCLUDED.country, tier = EXCLUDED.tier`,
      [
        customerId,
        normalizedOrder.customer.email,
        normalizedOrder.customer.fullName,
        normalizedOrder.customer.country,
        normalizedOrder.customer.tier
      ]
    );

    for (const item of order.items) {
      await client.query(
        `INSERT INTO products (id, sku, name, category, unit_price_cents, stock)
         VALUES ($1, $2, $3, $4, $5, 0)
         ON CONFLICT (id) DO UPDATE SET
           sku = EXCLUDED.sku, name = EXCLUDED.name, category = EXCLUDED.category,
           unit_price_cents = EXCLUDED.unit_price_cents`,
        [item.productId, item.sku, item.name, item.category, item.unitPriceCents]
      );

      await client.query('DELETE FROM product_tags WHERE product_id = $1', [item.productId]);
      for (const label of new Set(item.tags)) {
        const slug = tagSlug(label);
        const tagId = `tag-ui-${slug}`.slice(0, 64);
        const tagResult = await client.query<{ id: string }>(
          `INSERT INTO tags (id, slug, label) VALUES ($1, $2, $3)
           ON CONFLICT (slug) DO UPDATE SET label = EXCLUDED.label
           RETURNING id`,
          [tagId, slug, label]
        );
        await client.query(
          'INSERT INTO product_tags (product_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
          [item.productId, tagResult.rows[0].id]
        );
      }
    }

    await client.query(
      `INSERT INTO orders (id, order_number, customer_id, status, shipping_city, total_cents, order_date, audit_version)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        id,
        order.orderNumber,
        customerId,
        order.status,
        order.shippingCity,
        order.totalCents,
        orderDate,
        order.auditVersion ?? 1
      ]
    );
    await insertRows(
      client,
      'order_items',
      ['order_id', 'product_id', 'quantity', 'unit_price_cents', 'line_total_cents'],
      order.items.map((item) => [id, item.productId, item.quantity, item.unitPriceCents, item.lineTotalCents])
    );
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return {
    order: { ...normalizedOrder, _id: id, orderDate: orderDate.toISOString(), auditVersion: order.auditVersion ?? 1 },
    durationMs: Number((performance.now() - startedAt).toFixed(3))
  };
}

export async function updateOrders(pool: Pool, filtered: boolean): Promise<number> {
  const result = filtered
    ? await pool.query(
        `UPDATE orders o SET status = 'PAID'
         FROM customers c
         WHERE o.customer_id = c.id AND o.status = 'PENDING' AND c.country = 'AT'
         RETURNING o.id`
      )
    : await pool.query('UPDATE orders SET audit_version = audit_version + 1 RETURNING id');
  return result.rowCount ?? result.rows.length;
}

export async function deleteOrders(pool: Pool, status: OrderStatus): Promise<number> {
  const result = await pool.query('DELETE FROM orders WHERE status = $1 RETURNING id', [status]);
  return result.rowCount ?? result.rows.length;
}

export async function setIndexes(pool: Pool, enabled: boolean): Promise<string[]> {
  return setSecondaryIndexes(pool, enabled);
}

export async function getIndexNames(pool: Pool): Promise<string[]> {
  return getSecondaryIndexNames(pool);
}

export async function aggregateCategories(pool: Pool): Promise<AggregationCategoryRow[]> {
  const result = await pool.query<{
    category: string;
    totalRevenueCents: string;
    itemCount: number;
    totalUnitsSold: number;
    avgUnitPriceCents: number;
  }>(
    `SELECT p.category,
            SUM(oi.line_total_cents)::text AS "totalRevenueCents",
            COUNT(oi.id)::integer AS "itemCount",
            SUM(oi.quantity)::integer AS "totalUnitsSold",
            ROUND(AVG(oi.unit_price_cents))::integer AS "avgUnitPriceCents"
     FROM order_items oi
     JOIN orders o ON o.id = oi.order_id
     JOIN products p ON p.id = oi.product_id
     WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
     GROUP BY p.category
     ORDER BY SUM(oi.line_total_cents) DESC`
  );
  return result.rows.map((row) => ({ ...row, totalRevenueCents: Number(row.totalRevenueCents) }));
}