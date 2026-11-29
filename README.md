# DBI Projekt — MongoDB vs. Relational DB Benchmark & CRUD Workbench

Full-points implementation for the DBI database comparison project ([`DETAILS.md`](./DETAILS.md)): comparing a **Frontend-Optimized Embedded MongoDB** model, **Normalized Referencing MongoDB** (`$lookup`), **JSON Schema Validated MongoDB**, **MongoDB Atlas Cloud**, and **Relational PostgreSQL** within the shared `apps/backend` API (see [`RELATIONAL_DB_PLAN.md`](./RELATIONAL_DB_PLAN.md) for its schema and API contract).

---

## Features & Points Mapping

- **Embedded MongoDB Model (`orders_embedded`)**: Customer snapshot, line items, and product tags embedded for 1-query frontend reads.
- **Referencing MongoDB Model (`customers_ref`, `products_ref`, `tags_ref`, `orders_ref`)**: Normalized NoSQL collections resolved via `$lookup` aggregation pipelines.
- **JSON Schema Validation (`orders_validated`)**: Collection-level `$jsonSchema` validator + 5 automated schema violation tests verifying MongoDB error code `121` (`DocumentValidationFailure`) + insert overhead benchmark.
- **Index Lifecycle Comparison**: Toggle secondary indexes ON/OFF across targets to measure write overhead vs. read/sort speedup.
- **Step 3 Scaling & CRUD Benchmarks + K6**:
  - Write scaling across `100`, `1,000`, and `100,000` orders
  - 4 Finds (No Filter, Filter, Filter+Projection, Filter+Projection+Sort)
  - 2 Updates (With Filter, Without Filter)
  - 1 Delete (With Filter)
  - Aggregation pipeline (`$match` -> `$unwind` -> `$group` -> `$sort`)
- **Relational PostgreSQL Backend**: Six normalized tables with a `product_tags` many-to-many relation, shared deterministic seeding, CRUD, aggregation, index toggles, and Step 3 benchmarks in the same backend workspace as MongoDB.
- **MongoDB Atlas Cloud Support**: Configure `MONGODB_ATLAS_URI` in `.env` to benchmark local Docker vs. Cloud.
- **Interactive React + Vite Workbench**: Live JSON Document Explorer, functional CRUD buttons, Schema Validator Lab, Target/Index switcher, and Recharts runtime comparison graphs + CSV/JSON export.

---

## Quick Start

### 1. Start MongoDB and PostgreSQL
```bash
docker compose up -d mongo postgres
```

### 2. Configure Environment
```bash
cp .env.example .env
# Optional: paste MONGODB_ATLAS_URI for Cloud comparison
```

### 3. Install & Build
```bash
npm install
npm run build
```

### 4. Start Backend & Frontend
```bash
# Terminal 1 (MongoDB + PostgreSQL API on :4000)
npm run dev:backend

# Terminal 2 (UI on :5173)
npm run dev:frontend
```

### 5. Run Integration Tests
```bash
npm test
```

### 6. Run K6 Step 3 Load & Scaling Benchmark
```bash
mkdir -p k6/results
npm run k6:step3
```
