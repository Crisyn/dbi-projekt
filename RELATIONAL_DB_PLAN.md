# Relational DB Implementation Plan (Handoff Guide for Teammate)

This document contains everything needed to implement the **Relational Database** side of the project so it integrates seamlessly with our shared **Benchmark Orchestrator**, **K6 suite**, and **React Frontend**.

> **Division of Work**:
> - **MongoDB + API + Frontend + K6 + Shared Seeder**: Implemented in this repo (`packages/shared`, `apps/backend`, `apps/frontend`, `k6/`).
> - **Relational DB Service (your part)**: Implement a PostgreSQL persistence service (recommended: Node.js/TypeScript + Fastify + `pg` or Prisma, OR Spring Boot / ASP.NET Core) exposing the HTTP adapter contract on **`http://localhost:4001/api/relational`** (configurable via `RELATIONAL_API_URL` in `.env`).

---

## 1. Local PostgreSQL Setup (Already Included in Repo!)

A `postgres:17-alpine` container is already configured in [`docker-compose.yml`](./docker-compose.yml):

```bash
docker compose up -d postgres
```

Connection details:
- **Host**: `localhost:5432`
- **Database**: `dbi_ecommerce`
- **User**: `dbi`
- **Password**: `dbi_secret`
- **URL**: `postgresql://dbi:dbi_secret@localhost:5432/dbi_ecommerce`

---

## 2. Relational Schema (6 Tables, `m:n` Relationship Included)

This satisfies **Step 1** (`>= 3 tables`, `m:n` relationship, scalable `10` to `100,000+` records):

```sql
CREATE TABLE IF NOT EXISTS customers (
  id          VARCHAR(64) PRIMARY KEY,
  email       VARCHAR(255) NOT NULL UNIQUE,
  full_name   VARCHAR(255) NOT NULL,
  country     VARCHAR(16)  NOT NULL,
  tier        VARCHAR(16)  NOT NULL CHECK (tier IN ('STANDARD', 'PRO', 'VIP')),
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS products (
  id               VARCHAR(64) PRIMARY KEY,
  sku              VARCHAR(64)  NOT NULL UNIQUE,
  name             VARCHAR(255) NOT NULL,
  category         VARCHAR(64)  NOT NULL,
  unit_price_cents INTEGER      NOT NULL CHECK (unit_price_cents >= 0),
  stock            INTEGER      NOT NULL CHECK (stock >= 0)
);

CREATE TABLE IF NOT EXISTS tags (
  id    VARCHAR(64) PRIMARY KEY,
  slug  VARCHAR(64)  NOT NULL UNIQUE,
  label VARCHAR(128) NOT NULL
);

-- m:n bridge between products and tags
CREATE TABLE IF NOT EXISTS product_tags (
  product_id VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  tag_id     VARCHAR(64) NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  PRIMARY KEY (product_id, tag_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id            VARCHAR(64) PRIMARY KEY,
  order_number  VARCHAR(64)  NOT NULL UNIQUE,
  customer_id   VARCHAR(64)  NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  status        VARCHAR(16)  NOT NULL CHECK (status IN ('PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED')),
  shipping_city VARCHAR(128) NOT NULL,
  total_cents   INTEGER      NOT NULL CHECK (total_cents >= 0),
  order_date    TIMESTAMPTZ  NOT NULL,
  audit_version INTEGER      NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS order_items (
  id               SERIAL PRIMARY KEY,
  order_id         VARCHAR(64) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id       VARCHAR(64) NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  quantity         INTEGER     NOT NULL CHECK (quantity >= 1),
  unit_price_cents INTEGER     NOT NULL CHECK (unit_price_cents >= 0),
  line_total_cents INTEGER     NOT NULL CHECK (line_total_cents >= 0)
);
```

### Toggleable Secondary Indexes (For Index vs No-Index Comparison)

Keep primary keys and unique constraints intact, and toggle these non-PK indexes via `POST /indexes`:

```sql
-- Enable indexes
CREATE INDEX IF NOT EXISTS idx_orders_status_total ON orders (status, total_cents DESC, order_date DESC);
CREATE INDEX IF NOT EXISTS idx_orders_customer_id  ON orders (customer_id);
CREATE INDEX IF NOT EXISTS idx_customers_country   ON customers (country);
CREATE INDEX IF NOT EXISTS idx_order_items_order   ON order_items (order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product ON order_items (product_id);
CREATE INDEX IF NOT EXISTS idx_products_category   ON products (category);

-- Disable indexes
DROP INDEX IF EXISTS idx_orders_status_total;
DROP INDEX IF EXISTS idx_orders_customer_id;
DROP INDEX IF EXISTS idx_customers_country;
DROP INDEX IF EXISTS idx_order_items_order;
DROP INDEX IF EXISTS idx_order_items_product;
DROP INDEX IF EXISTS idx_products_category;
```

---

## 3. Deterministic Seeding Rules (Must Match MongoDB Data!)

To make runtime comparisons mathematically fair, **both** databases must hold the exact same records and distributions:
- Reuse `generateNormalizedDataset(count, seed = 42)` directly from `packages/shared` (if you implement the relational service in TypeScript/Node — recommended!) OR accept the JSON payload from `POST /api/relational/seed` or reproduce the exact distribution:
  - **20 Tags** (`tag-01` .. `tag-20`)
  - **`max(20, min(500, floor(count / 5)))` Customers** across `['AT', 'DE', 'CH', 'US', 'UK', 'FR']` and tiers `['STANDARD', 'PRO', 'VIP']`
  - **`max(30, min(500, floor(count / 4)))` Products** across `['Electronics', 'Audio', 'Office', 'Home', 'Wearables', 'Gaming']` with 1–3 tags each (`product_tags` m:n)
  - **`count` Orders** (`10` to `100,000+`), each with 1–4 `order_items`, statuses distributed evenly/deterministically across `['PENDING', 'PAID', 'SHIPPED', 'DELIVERED', 'CANCELLED']`.

**Important for `100,000` Writes Performance**:
- Do NOT execute `100,000` individual `INSERT` roundtrips sequentially!
- Use batched multi-row `INSERT`s (e.g., chunks of `1,000`–`2,000` rows inside a transaction, or PostgreSQL `COPY` / `unnest` bulk insert) so `100,000` orders + ~`250,000` order items insert in seconds rather than minutes.

---

## 4. Exact SQL Equivalents for Step 3 & Bonus Benchmarks

Measure only the DB operation time (in `ms`, excluding HTTP framework parsing) around each query:

### 4.1 Find 1 — Without Filter (Limit 100 for Frontend/Payload Parity)
```sql
SELECT o.*, c.email, c.full_name, c.country, c.tier
FROM orders o
JOIN customers c ON c.id = o.customer_id
LIMIT 100;
```
*(Note: To match MongoDB's embedded order view, either hydrate `order_items` + `products` + `tags` in a second query or use `json_agg` so the same data shape is returned!)*

### 4.2 Find 2 — With Filter (`status`, `country`, `minTotalCents`)
```sql
SELECT o.id, o.order_number, o.order_date, o.status, o.shipping_city, o.total_cents,
       c.id AS customer_id, c.email, c.full_name, c.country, c.tier
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status = $1
  AND c.country = $2
  AND o.total_cents >= $3
LIMIT 100;
```

### 4.3 Find 3 — Filter + Projection
```sql
SELECT o.order_number, o.status, o.total_cents, c.full_name
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status = $1
  AND c.country = $2
  AND o.total_cents >= $3
LIMIT 100;
```

### 4.4 Find 4 — Filter + Projection + Sorting
```sql
SELECT o.order_number, o.status, o.total_cents, o.order_date, c.full_name
FROM orders o
JOIN customers c ON c.id = o.customer_id
WHERE o.status = $1
  AND c.country = $2
  AND o.total_cents >= $3
ORDER BY o.total_cents DESC, o.order_date DESC
LIMIT 100;
```

### 4.5 Update 1 — With Filter
```sql
UPDATE orders o
SET status = 'PAID'
FROM customers c
WHERE o.customer_id = c.id
  AND o.status = 'PENDING'
  AND c.country = 'AT';
```

### 4.6 Update 2 — Without Filter
```sql
UPDATE orders
SET audit_version = audit_version + 1;
```

### 4.7 Delete — With Filter
```sql
DELETE FROM orders
WHERE status = 'CANCELLED';
```
*(Relies on `ON DELETE CASCADE` on `order_items.order_id`.)*

### 4.8 Bonus Aggregation — Category Revenue & Order-Line Metrics
```sql
SELECT p.category,
       SUM(oi.line_total_cents)::BIGINT AS total_revenue_cents,
       COUNT(oi.id)::INTEGER            AS item_count,
       SUM(oi.quantity)::INTEGER        AS total_units_sold,
       ROUND(AVG(oi.unit_price_cents))::INTEGER AS avg_unit_price_cents
FROM order_items oi
JOIN orders o   ON o.id = oi.order_id
JOIN products p ON p.id = oi.product_id
WHERE o.status IN ('PAID', 'SHIPPED', 'DELIVERED')
GROUP BY p.category
ORDER BY total_revenue_cents DESC;
```

---

## 5. HTTP Adapter Contract (`http://localhost:4001/api/relational`)

Our backend (`apps/backend`) calls these exact routes when `relational` is selected in the frontend or Step 3 benchmark runner. Implement them with JSON responses matching the TypeScript shapes in [`packages/shared/src/types.ts`](./packages/shared/src/types.ts):

### `GET /api/relational/health`
```json
{
  "ok": true,
  "target": "relational",
  "engine": "postgresql",
  "indexesEnabled": true,
  "orderCount": 1000
}
```

### `POST /api/relational/seed`
Request body: `{ "count": 1000, "reset": true, "seed": 42 }`
Response:
```json
{
  "target": "relational",
  "count": 1000,
  "durationMs": 84.52,
  "docsPerSecond": 11831.5
}
```

### `POST /api/relational/indexes`
Request body: `{ "enabled": true }`
Response:
```json
{
  "target": "relational",
  "indexesEnabled": true,
  "durationMs": 19.4,
  "indexes": ["idx_orders_status_total", "idx_orders_customer_id", "..."]
}
```

### `GET /api/relational/crud/orders`
Query params: `?mode=all|filter|filter-projection|filter-projection-sort&status=PAID&country=AT&minTotalCents=10000&limit=50`
Response:
```json
{
  "target": "relational",
  "mode": "filter-projection-sort",
  "durationMs": 4.21,
  "count": 50,
  "items": [ ... ]
}
```

### `POST /api/relational/crud/orders`
Creates a single order (plus its `order_items` row(s) in a transaction) and returns `{ "target": "relational", "durationMs": 2.15, "order": { ... } }`.

### `PATCH /api/relational/crud/orders`
Request body: `{ "filtered": true }` (or `false` for unfiltered)
Response: `{ "target": "relational", "filtered": true, "modifiedCount": 42, "durationMs": 6.18 }`

### `DELETE /api/relational/crud/orders`
Query/Body: `{ "status": "CANCELLED" }`
Response: `{ "target": "relational", "deletedCount": 195, "durationMs": 5.04 }`

### `POST /api/relational/benchmarks/step3`
Request body: `{ "scales": [100, 1000, 100000], "indexEnabled": false }`
Runs the full Step 3 sequence (for each scale: reset+seed write timing; then on the final scale: 4 Finds, 2 Updates, 1 Delete) and returns a `TargetStep3Result` JSON object matching `packages/shared/src/types.ts`.

### `GET /api/relational/benchmarks/aggregation`
Runs the category revenue `JOIN + GROUP BY` query and returns:
```json
{
  "target": "relational",
  "durationMs": 14.8,
  "rows": [
    {
      "category": "Electronics",
      "totalRevenueCents": 18294000,
      "itemCount": 1450,
      "totalUnitsSold": 3210,
      "avgUnitPriceCents": 12616
    }
  ]
}
```

---

## 6. Teammate Verification Checklist

1. Start PostgreSQL: `docker compose up -d postgres`.
2. Run migrations / create the 6 tables (`customers`, `products`, `tags`, `product_tags`, `orders`, `order_items`).
3. Verify `GET http://localhost:4001/api/relational/health` returns `200 OK`.
4. Seed `1,000` records via `POST http://localhost:4001/api/relational/seed` and verify row counts across all 6 tables.
5. Start the main backend (`apps/backend` on `:4000`) and frontend (`apps/frontend` on `:5173`), select **Mongo Embedded + Relational** in the Benchmark Dashboard, and run the sequential comparison!
