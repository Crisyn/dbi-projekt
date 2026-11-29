# Oral Exam Preparation & Architecture Trade-Offs (`Abgabe` — 1.0 pt)

Quick reference for defending architectural decisions and benchmark observations during the oral exam.

---

## 1. Embedded vs. Referencing vs. Relational (Normalization)

| Aspect | MongoDB Embedded (`orders_embedded`) | MongoDB Referencing (`orders_ref`) | Relational PostgreSQL |
| --- | --- | --- | --- |
| **Read pattern (Order UI)** | Single `find()` — zero joins | Requires `$lookup` across collections | Requires `JOIN` across `orders`, `customers`, `order_items`, `products`, `tags` |
| **m:n Relationship (`Product <-> Tag`)** | Embedded `tags: string[]` inside each item | `products.tagIds[]` array | `product_tags` bridge table with composite PK |
| **Write amplification** | Fast single-doc insert; larger doc payload & data duplication | Multiple inserts across collections if entities change | Multi-table transactional inserts (`orders` + `order_items`) |
| **Data consistency on update** | Updating a customer name/product price does **not** retroactively rewrite historical order snapshots (often desired for invoices!) | Single source of truth in `customers_ref` / `products_ref` | ACID foreign keys + single source of truth |

---

## 2. Impact of Secondary Indexes (`+1.0 pt`)

- **Writes (`100` / `1,000` / `100,000`)**: Slightly **slower** with indexes enabled because MongoDB must update each B-tree index (`idx_status_country_total`, `idx_order_date`, `idx_items_category`) on every inserted document.
- **Reads (`Find 2, 3, 4`) & Filtered Updates/Deletes**: Dramatically **faster** (`IXSCAN` vs full `COLLSCAN`), especially for compound filter+sort (`{ status: 1, 'customer.country': 1, totalCents: -1, orderDate: -1 }`), which avoids in-memory `SORT` stages.
- **Projection (`Find 3`)**: Reduces BSON serialization + network payload size; when all projected fields are in the index, MongoDB can even perform a **covered query** without fetching full documents.

---

## 3. JSON Schema Validation (`+0.75 pts`)

- Enforced server-side via `$jsonSchema` (`validationLevel: 'strict'`, `validationAction: 'error'`).
- Invalid writes fail atomically with MongoDB error code **`121` (`DocumentValidationFailure`)** before persisting.
- Trade-off: Adds modest CPU validation overhead per write in exchange for relational-like structural guarantees at the database boundary.

---

## 4. Local Docker vs. MongoDB Atlas Cloud (`+0.5 pts`)

- Identical driver & query shapes, but Atlas adds TLS handshake + WAN round-trip latency per operation.
- Demonstrates why **batching (`insertMany`)** and **single-query embedded documents** matter far more in cloud environments than on `localhost`: every extra `$lookup` or round-trip multiplies network RTT impact.
