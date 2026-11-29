import type { Collection, Db, Document, IndexSpecification } from 'mongodb';
import {
  type AggregationCategoryRow,
  type CustomerRecord,
  type EmbeddedOrder,
  type FindQueryParams,
  type ProductRecord,
  type RefOrder,
  type TagRecord,
  type TargetStatus,
  generateNormalizedDataset
} from '@dbi/shared';
import { measureMs } from '../services/timer.js';
import type {
  AggregationResult,
  DeleteResult,
  FindResult,
  IndexResult,
  PersistenceTarget,
  SeedResult,
  UpdateResult
} from './mongoTarget.js';

const COLLECTIONS = {
  customers: 'customers_ref',
  tags: 'tags_ref',
  products: 'products_ref',
  orders: 'orders_ref'
} as const;

const REF_INDEXES: Array<{ collection: keyof typeof COLLECTIONS; name: string; spec: IndexSpecification }> = [
  { collection: 'orders', name: 'idx_ref_status_total_date', spec: { status: 1, totalCents: -1, orderDate: -1 } },
  { collection: 'orders', name: 'idx_ref_customer_id', spec: { customerId: 1 } },
  { collection: 'customers', name: 'idx_ref_country', spec: { country: 1 } },
  { collection: 'products', name: 'idx_ref_category', spec: { category: 1 } }
];

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

export class ReferencingOrderRepository implements PersistenceTarget {
  public readonly targetId = 'mongo-referencing' as const;
  public readonly label = 'MongoDB Referencing ($lookup)';

  constructor(private readonly getDb: () => Promise<Db>) {}

  private collections(db: Db) {
    return {
      customers: db.collection<CustomerRecord>(COLLECTIONS.customers),
      tags: db.collection<TagRecord>(COLLECTIONS.tags),
      products: db.collection<ProductRecord>(COLLECTIONS.products),
      orders: db.collection<RefOrder>(COLLECTIONS.orders)
    };
  }

  private async readOrderIndexes(db: Db): Promise<string[]> {
    const existing = await db.listCollections({ name: COLLECTIONS.orders }).toArray();
    if (existing.length === 0) return [];
    const indexes = await db.collection(COLLECTIONS.orders).listIndexes().toArray();
    return indexes.map((idx) => String(idx.name)).filter((n) => n !== '_id_');
  }

  async getStatus(): Promise<TargetStatus> {
    try {
      const db = await this.getDb();
      const exists = (await db.listCollections({ name: COLLECTIONS.orders }).toArray()).length > 0;
      if (!exists) {
        return {
          target: this.targetId,
          label: this.label,
          configured: true,
          connected: true,
          indexesEnabled: false,
          orderCount: 0,
          indexNames: []
        };
      }
      const cols = this.collections(db);
      const [orderCount, indexNames] = await Promise.all([
        cols.orders.countDocuments(),
        this.readOrderIndexes(db)
      ]);
      return {
        target: this.targetId,
        label: this.label,
        configured: true,
        connected: true,
        indexesEnabled: indexNames.length > 0,
        orderCount,
        indexNames
      };
    } catch (err) {
      return {
        target: this.targetId,
        label: this.label,
        configured: true,
        connected: false,
        indexesEnabled: false,
        orderCount: 0,
        indexNames: [],
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  async seed(count: number, reset = true, seed = 42): Promise<SeedResult> {
    const db = await this.getDb();
    const hadIndexes = (await this.readOrderIndexes(db)).length > 0;

    if (reset) {
      await Promise.all(
        Object.values(COLLECTIONS).map(async (name) => {
          const exists = (await db.listCollections({ name }).toArray()).length > 0;
          if (exists) await db.collection(name).drop();
        })
      );
      if (hadIndexes) {
        await this.setIndexes(true);
      }
    }

    const cols = this.collections(db);
    const dataset = generateNormalizedDataset(count, seed);

    const itemsByOrderId = new Map<string, RefOrder['items']>();
    for (const item of dataset.orderItems) {
      const list = itemsByOrderId.get(item.orderId) ?? [];
      list.push({
        productId: item.productId,
        quantity: item.quantity,
        unitPriceCents: item.unitPriceCents,
        lineTotalCents: item.lineTotalCents
      });
      itemsByOrderId.set(item.orderId, list);
    }

    const refOrders: RefOrder[] = dataset.orders.map((ord) => ({
      orderNumber: ord.orderNumber,
      orderDate: new Date(ord.orderDate),
      status: ord.status,
      shippingCity: ord.shippingCity,
      totalCents: ord.totalCents,
      auditVersion: ord.auditVersion,
      customerId: ord.customerId,
      items: itemsByOrderId.get(ord.id) ?? []
    }));

    const { durationMs } = await measureMs(async () => {
      if (reset) {
        if (dataset.tags.length > 0) await cols.tags.insertMany(dataset.tags, { ordered: false });
        if (dataset.customers.length > 0) await cols.customers.insertMany(dataset.customers, { ordered: false });
        if (dataset.products.length > 0) await cols.products.insertMany(dataset.products, { ordered: false });
      }
      for (const batch of chunk(refOrders, 2000)) {
        await cols.orders.insertMany(batch, { ordered: false });
      }
    });

    const docsPerSecond = durationMs > 0 ? Number(((count / durationMs) * 1000).toFixed(1)) : count;
    return { target: this.targetId, count, durationMs, docsPerSecond };
  }

  async createOrder(order: EmbeddedOrder): Promise<{ durationMs: number; order: EmbeddedOrder }> {
    const db = await this.getDb();
    const cols = this.collections(db);

    const { durationMs } = await measureMs(async () => {
      await cols.customers.updateOne(
        { id: order.customer.customerId },
        {
          $setOnInsert: {
            id: order.customer.customerId,
            email: order.customer.email,
            fullName: order.customer.fullName,
            country: order.customer.country,
            tier: order.customer.tier,
            createdAt: new Date().toISOString()
          }
        },
        { upsert: true }
      );

      for (const item of order.items) {
        await cols.products.updateOne(
          { id: item.productId },
          {
            $setOnInsert: {
              id: item.productId,
              sku: item.sku,
              name: item.name,
              category: item.category,
              unitPriceCents: item.unitPriceCents,
              stock: 100,
              tagIds: []
            }
          },
          { upsert: true }
        );
      }

      await cols.orders.insertOne({
        orderNumber: order.orderNumber,
        orderDate: order.orderDate instanceof Date ? order.orderDate : new Date(order.orderDate),
        status: order.status,
        shippingCity: order.shippingCity,
        totalCents: order.totalCents,
        auditVersion: order.auditVersion ?? 1,
        customerId: order.customer.customerId,
        items: order.items.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPriceCents: item.unitPriceCents,
          lineTotalCents: item.lineTotalCents
        }))
      });
    });

    return { durationMs, order };
  }

  async findOrders(params: FindQueryParams): Promise<FindResult> {
    const db = await this.getDb();
    const cols = this.collections(db);
    const limit = Math.min(Math.max(params.limit ?? 100, 1), 1000);

    const pipeline: Document[] = [];
    if (params.mode !== 'all') {
      pipeline.push({
        $match: {
          status: params.status ?? 'PAID',
          totalCents: { $gte: params.minTotalCents ?? 10000 }
        }
      });
    }

    pipeline.push(
      {
        $lookup: {
          from: COLLECTIONS.customers,
          localField: 'customerId',
          foreignField: 'id',
          as: 'customerDoc'
        }
      },
      { $unwind: { path: '$customerDoc', preserveNullAndEmptyArrays: true } }
    );

    if (params.mode !== 'all') {
      pipeline.push({
        $match: { 'customerDoc.country': params.country ?? 'AT' }
      });
    }

    if (params.mode === 'filter-projection-sort') {
      pipeline.push({ $sort: { totalCents: -1, orderDate: -1 } });
    }

    pipeline.push({ $limit: limit });

    if (params.mode === 'filter-projection' || params.mode === 'filter-projection-sort') {
      pipeline.push({
        $project: {
          orderNumber: 1,
          status: 1,
          totalCents: 1,
          orderDate: 1,
          'customer.fullName': '$customerDoc.fullName'
        }
      });
    } else {
      pipeline.push(
        {
          $lookup: {
            from: COLLECTIONS.products,
            localField: 'items.productId',
            foreignField: 'id',
            as: 'productDocs'
          }
        },
        {
          $project: {
            orderNumber: 1,
            orderDate: 1,
            status: 1,
            shippingCity: 1,
            totalCents: 1,
            auditVersion: 1,
            customer: {
              customerId: '$customerDoc.id',
              email: '$customerDoc.email',
              fullName: '$customerDoc.fullName',
              country: '$customerDoc.country',
              tier: '$customerDoc.tier'
            },
            items: 1,
            productDocs: 1
          }
        }
      );
    }

    const { result: items, durationMs } = await measureMs(async () => {
      return cols.orders.aggregate(pipeline).toArray();
    });

    return {
      target: this.targetId,
      mode: params.mode,
      durationMs,
      count: items.length,
      items
    };
  }

  async updateOrders(filtered: boolean): Promise<UpdateResult> {
    const db = await this.getDb();
    const cols = this.collections(db);

    const { result, durationMs } = await measureMs(async () => {
      if (filtered) {
        const atCustomers = await cols.customers.find({ country: 'AT' }, { projection: { id: 1 } }).toArray();
        const atIds = atCustomers.map((c) => c.id);
        return cols.orders.updateMany(
          { status: 'PENDING', customerId: { $in: atIds } },
          { $set: { status: 'PAID' } }
        );
      }
      return cols.orders.updateMany({}, { $inc: { auditVersion: 1 } });
    });

    return {
      target: this.targetId,
      filtered,
      modifiedCount: result.modifiedCount,
      durationMs
    };
  }

  async deleteOrders(status: EmbeddedOrder['status'] = 'CANCELLED'): Promise<DeleteResult> {
    const db = await this.getDb();
    const cols = this.collections(db);
    const { result, durationMs } = await measureMs(async () => {
      return cols.orders.deleteMany({ status });
    });

    return {
      target: this.targetId,
      deletedCount: result.deletedCount,
      durationMs
    };
  }

  async setIndexes(enabled: boolean): Promise<IndexResult> {
    const db = await this.getDb();
    const cols = this.collections(db);

    const { durationMs } = await measureMs(async () => {
      if (enabled) {
        for (const def of REF_INDEXES) {
          const targetCol: Collection<Document> = cols[def.collection] as unknown as Collection<Document>;
          await targetCol.createIndex(def.spec, { name: def.name });
        }
      } else {
        for (const name of Object.values(COLLECTIONS)) {
          const exists = (await db.listCollections({ name }).toArray()).length > 0;
          if (!exists) continue;
          const col = db.collection(name);
          const indexes = await col.listIndexes().toArray();
          for (const idx of indexes) {
            if (idx.name !== '_id_') {
              await col.dropIndex(String(idx.name));
            }
          }
        }
      }
    });

    const indexes = await this.readOrderIndexes(db);
    return {
      target: this.targetId,
      indexesEnabled: indexes.length > 0,
      durationMs,
      indexes
    };
  }

  async runAggregation(): Promise<AggregationResult> {
    const db = await this.getDb();
    const cols = this.collections(db);
    const indexes = await this.readOrderIndexes(db);

    const { result: rows, durationMs } = await measureMs(async () => {
      return cols.orders
        .aggregate<AggregationCategoryRow>([
          { $match: { status: { $in: ['PAID', 'SHIPPED', 'DELIVERED'] } } },
          { $unwind: '$items' },
          {
            $lookup: {
              from: COLLECTIONS.products,
              localField: 'items.productId',
              foreignField: 'id',
              as: 'productDoc'
            }
          },
          { $unwind: '$productDoc' },
          {
            $group: {
              _id: '$productDoc.category',
              totalRevenueCents: { $sum: '$items.lineTotalCents' },
              itemCount: { $sum: 1 },
              totalUnitsSold: { $sum: '$items.quantity' },
              avgUnitPriceCents: { $avg: '$items.unitPriceCents' }
            }
          },
          {
            $project: {
              _id: 0,
              category: '$_id',
              totalRevenueCents: 1,
              itemCount: 1,
              totalUnitsSold: 1,
              avgUnitPriceCents: { $round: ['$avgUnitPriceCents', 0] }
            }
          },
          { $sort: { totalRevenueCents: -1 } }
        ])
        .toArray();
    });

    return {
      target: this.targetId,
      indexesEnabled: indexes.length > 0,
      durationMs,
      rows
    };
  }
}
