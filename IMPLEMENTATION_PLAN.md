# DBI Projekt — Master Implementation Plan (Full Points Blueprint)

This document maps every requirement in [DETAILS.md](./DETAILS.md) to our concrete implementation, ensuring we cover **all mandatory points (6.0 pts)** and **all optional bonus points (5.25+ pts + K6 bonus)** to comfortably reach the **10.0-point grade cap**.

---

## 1. Grading & Points Breakdown

### Mandatory Section ("Verpflichtender Teil" — max 6.0 points)

| Step | Requirement | Our Implementation | Points |
| --- | --- | --- | --- |
| **Step 1** | Select/define a relational reference project with scalable seed integration (`10` to `100,000`), >= 3 tables, ideally an `m:n` relationship | E-Commerce domain with 6 relational tables (`customers`, `products`, `tags`, `product_tags` m:n, `orders`, `order_items`) and deterministic Mulberry32 seed generator (`10`–`100,000+`). Spec in [`RELATIONAL_DB_PLAN.md`](./RELATIONAL_DB_PLAN.md). | Team Prerequisite |
| **Step 2a** | Frontend-optimized **Embedded** JSON model | `orders_embedded` collection: embeds customer snapshot + order line items + embedded product & tag arrays so any order view loads in 1 single query without joins. | **1.0 pt** |
| **Step 2b** | Runnable MongoDB API implementation executing Step 3 | TypeScript + Fastify + native `mongodb` driver (`apps/backend`) supporting full CRUD, bulk seeding, and timing instrumentation. | **1.0 pt** |
| **Step 3** | CRUD & scaling benchmarks (`100`, `1,000`, `100,000` writes; 4 Finds; 2 Updates; 1 Delete) + sequential comparison vs Relational DB + **K6** | Automated `BenchmarkService` + sequential multi-target runner (`Mongo` -> `Relational HTTP Adapter`) + **K6** scripts (`k6/step3-benchmark.js`) for extra points. | **2.0 pts (+ K6 bonus)** |
| **Abgabe** | On-time submission + Exam Q&A | Clean Git history, reproducible Docker setup, CSV/JSON benchmark exports, and `EXAM_PREP.md` trade-off guide. | **2.0 pts** |

### Optional Section ("Erweiterte Kompetenzen" — up to 5.25+ bonus points)

| Bonus Feature | Our Implementation | Points |
| --- | --- | --- |
| **Aggregation Query + Relational Comparison** | `$match` -> `$unwind` -> `$group` -> `$sort` revenue & top-tags pipeline across Embedded & Referencing models, compared against SQL `JOIN + GROUP BY`. | **0.50 pts** |
| **Referencing Model Variant + Full Comparison** | Normalized MongoDB collections (`customers`, `products`, `tags`, `orders_ref`) hydrated via `$lookup` pipelines, running the full Step 3 suite side-by-side with Embedded & Relational. | **1.00 pt** |
| **Cloud Implementation + Runtime Comparison** | `mongo-cloud` target via `MONGODB_ATLAS_URI` in `.env`, running identical benchmarks against MongoDB Atlas to compare local Docker vs Cloud network/TLS latency. | **0.50 pts** |
| **JSON Schema Validation + Runtime Comparison + Violation Tests** | `orders_validated` collection enforced by server-side `$jsonSchema` (`validationLevel: 'strict'`, `validationAction: 'error'`), overhead benchmark vs unvalidated, and 5 automated negative tests triggering MongoDB error `121`. | **0.75 pts** |
| **CRUD & Test-Functional Frontend (Not Swagger)** | React + Vite + Tailwind + Recharts dashboard (`apps/frontend`) with JSON Data Explorer, interactive CRUD action buttons, Schema Validator Lab, Index toggle, and live runtime comparison charts. | **1.50 pts** |
| **Index Comparison on MongoDB Structure** | One-click `ensureIndexes` / `dropIndexes` lifecycle across targets; measures write overhead vs read/sort/update/delete speedup across scales. | **1.00 pt** |

**Total Achievable: 11.25+ points (Grade cap: 10.0 points).**

---

## 2. Architecture & Monorepo Layout

```text
dbi-projekt/
├── DETAILS.md                     # Original assignment requirements
├── IMPLEMENTATION_PLAN.md         # This full-points master plan
├── RELATIONAL_DB_PLAN.md          # Complete handoff guide for Relational DB teammate
├── EXAM_PREP.md                   # Oral exam defense notes & trade-off comparison
├── docker-compose.yml             # MongoDB 7, PostgreSQL 17 (for teammate), K6 runner
├── packages/
│   └── shared/                    # Shared TypeScript contracts & deterministic PRNG seeder
├── apps/
│   ├── backend/                   # Fastify + native mongodb driver + benchmark orchestrator
│   └── frontend/                  # React + Vite interactive CRUD & benchmark dashboard
└── k6/                            # K6 load & Step 3 benchmark scripts
```

---

## 3. MongoDB Data Models

### 3.1 Embedded Model (`orders_embedded` — Frontend-Optimized)
Designed so a frontend Order Details / Order List screen fetches everything in **1 read query** with zero `$lookup` joins:
- `customer`: `{ customerId, email, fullName, country, tier }`
- `items[]`: `[{ productId, sku, name, category, quantity, unitPriceCents, lineTotalCents, tags[] }]`
- Top-level fields: `orderNumber`, `orderDate`, `status`, `shippingCity`, `totalCents`, `auditVersion`

### 3.2 Referencing Model (`customers`, `products`, `tags`, `orders_ref`)
Normalized NoSQL design preserving `m:n` via `products.tagIds[]` and `1:n` via `orders_ref.customerId` and `orders_ref.items[].productId`. Reads resolve related entities via `$lookup` pipelines to benchmark join cost in MongoDB.

### 3.3 Schema-Validated Model (`orders_validated`)
Identical document shape to `orders_embedded`, protected by MongoDB native `$jsonSchema` (`bsonType: 'object'`, required fields, status/tier enums, `minimum: 0` on prices/quantities, `minItems: 1` on `items`).

---

## 4. Step 3 Benchmark Matrix

Every target (`mongo-embedded`, `mongo-referencing`, `mongo-validated`, `mongo-cloud`, `relational`) executes the exact same deterministic operations measured in milliseconds (`performance.now()`):

1. **Write Scaling**: Insert `100`, `1,000`, and `100,000` orders in clean chunks (measuring total ms + docs/sec), tested both **without secondary indexes** and **with secondary indexes**.
2. **4 Find Operations**:
   - **Find 1 (No Filter)**: `find({}).limit(100)`
   - **Find 2 (With Filter)**: `status = 'PAID' AND country = 'AT' AND totalCents >= 10000`
   - **Find 3 (Filter + Projection)**: Same filter, returning only `orderNumber`, `status`, `totalCents`, `customer.fullName`
   - **Find 4 (Filter + Projection + Sort)**: Same filter + projection, sorted by `totalCents DESC, orderDate DESC`
3. **2 Update Operations**:
   - **Update 1 (With Filter)**: Update `PENDING` orders in `AT` to `PAID`
   - **Update 2 (Without Filter)**: Increment `auditVersion` across all documents in the collection
4. **1 Delete Operation**:
   - **Delete (With Filter)**: Delete all `CANCELLED` orders
5. **Aggregation Query**:
   - Revenue, order-line count, and average unit price grouped by `items.category`, sorted descending by revenue.
