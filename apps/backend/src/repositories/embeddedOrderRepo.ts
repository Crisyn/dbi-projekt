import type { Collection, Db, Document, IndexSpecification } from 'mongodb';
import {
  type AggregationCategoryRow,
  type EmbeddedOrder,
  type FindQueryParams,
  type TargetId,
  type TargetStatus,
  iterateEmbeddedOrderChunks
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

interface IndexDef {
  name: string;
  spec: IndexSpecification;
}

const EMBEDDED_INDEXES: IndexDef[] = [
  { name: 'idx_status_country_total', spec: { status: 1, 'customer.country': 1, totalCents: -1, orderDate: -1 } },
  { name: 'idx_order_date', spec: { orderDate: -1 } },
  { name: 'idx_items_category', spec: { 'items.category': 1 } }
];

export class EmbeddedOrderRepository implements PersistenceTarget {
  constructor(
    private readonly getDb: () => Promise<Db>,
    private readonly collectionName: string,
    public readonly targetId: TargetId,
    public readonly label: string,
    private readonly schemaValidator?: Document,
    private readonly isConfigured: () => boolean = () => true
  ) {}

  private async ensureCollection(db: Db, reset: boolean): Promise<Collection<EmbeddedOrder>> {
    const existing = await db.listCollections({ name: this.collectionName }).toArray();
    if (reset && existing.length > 0) {
      await db.collection(this.collectionName).drop();
    }

    if (reset || existing.length === 0) {
      if (this.schemaValidator) {
        await db.createCollection(this.collectionName, {
          validator: this.schemaValidator,
          validationLevel: 'strict',
          validationAction: 'error'
        });
      } else {
        await db.createCollection(this.collectionName);
      }
    } else if (this.schemaValidator) {
      await db.command({
        collMod: this.collectionName,
        validator: this.schemaValidator,
        validationLevel: 'strict',
        validationAction: 'error'
      });
    }

    return db.collection<EmbeddedOrder>(this.collectionName);
  }

  private async readIndexState(collection: Collection<EmbeddedOrder>): Promise<string[]> {
    const indexes = await collection.listIndexes().toArray();
    return indexes.map((idx) => String(idx.name)).filter((name) => name !== '_id_');
  }

  async getStatus(): Promise<TargetStatus> {
    if (!this.isConfigured()) {
      return {
        target: this.targetId,
        label: this.label,
        configured: false,
        connected: false,
        indexesEnabled: false,
        orderCount: 0,
        indexNames: [],
        error: 'Cloud connection URI is not configured in .env'
      };
    }

    try {
      const db = await this.getDb();
      const exists = (await db.listCollections({ name: this.collectionName }).toArray()).length > 0;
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
      const collection = db.collection<EmbeddedOrder>(this.collectionName);
      const [orderCount, indexNames] = await Promise.all([
        collection.countDocuments(),
        this.readIndexState(collection)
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
    const hadIndexes =
      !reset &&
      (await db.listCollections({ name: this.collectionName }).toArray()).length > 0 &&
      (await this.readIndexState(db.collection<EmbeddedOrder>(this.collectionName))).length > 0;

    const existingIndexes =
      reset && (await db.listCollections({ name: this.collectionName }).toArray()).length > 0
        ? await this.readIndexState(db.collection<EmbeddedOrder>(this.collectionName))
        : [];

    const collection = await this.ensureCollection(db, reset);
    if (reset && existingIndexes.length > 0) {
      for (const idx of EMBEDDED_INDEXES) {
        if (existingIndexes.includes(idx.name)) {
          await collection.createIndex(idx.spec, { name: idx.name });
        }
      }
    } else if (hadIndexes) {
      // Keep existing indexes intact when appending
    }

    const { durationMs } = await measureMs(async () => {
      for (const chunk of iterateEmbeddedOrderChunks(count, 2000, seed)) {
        await collection.insertMany(chunk, { ordered: false });
      }
    });

    const docsPerSecond = durationMs > 0 ? Number(((count / durationMs) * 1000).toFixed(1)) : count;
    return {
      target: this.targetId,
      count,
      durationMs,
      docsPerSecond
    };
  }

  async createOrder(order: EmbeddedOrder): Promise<{ durationMs: number; order: EmbeddedOrder }> {
    const db = await this.getDb();
    const collection = await this.ensureCollection(db, false);
    const normalized: EmbeddedOrder = {
      ...order,
      orderDate: order.orderDate instanceof Date ? order.orderDate : new Date(order.orderDate),
      auditVersion: order.auditVersion ?? 1
    };

    const { durationMs } = await measureMs(async () => {
      await collection.insertOne(normalized);
    });

    return { durationMs, order: normalized };
  }

  async findOrders(params: FindQueryParams): Promise<FindResult> {
    const db = await this.getDb();
    const collection = await this.ensureCollection(db, false);
    const limit = Math.min(Math.max(params.limit ?? 100, 1), 1000);
    const filter =
      params.mode === 'all'
        ? {}
        : {
            status: params.status ?? 'PAID',
            'customer.country': params.country ?? 'AT',
            totalCents: { $gte: params.minTotalCents ?? 10000 }
          };

    const projection =
      params.mode === 'filter-projection' || params.mode === 'filter-projection-sort'
        ? { orderNumber: 1, status: 1, totalCents: 1, orderDate: 1, 'customer.fullName': 1 }
        : undefined;

    const { result: items, durationMs } = await measureMs(async () => {
      let cursor = collection.find(filter, projection ? { projection } : undefined);
      if (params.mode === 'filter-projection-sort') {
        cursor = cursor.sort({ totalCents: -1, orderDate: -1 });
      }
      return cursor.limit(limit).toArray();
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
    const collection = await this.ensureCollection(db, false);

    const { result, durationMs } = await measureMs(async () => {
      if (filtered) {
        return collection.updateMany(
          { status: 'PENDING', 'customer.country': 'AT' },
          { $set: { status: 'PAID' } }
        );
      }
      return collection.updateMany({}, { $inc: { auditVersion: 1 } });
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
    const collection = await this.ensureCollection(db, false);

    const { result, durationMs } = await measureMs(async () => {
      return collection.deleteMany({ status });
    });

    return {
      target: this.targetId,
      deletedCount: result.deletedCount,
      durationMs
    };
  }

  async setIndexes(enabled: boolean): Promise<IndexResult> {
    const db = await this.getDb();
    const collection = await this.ensureCollection(db, false);

    const { durationMs } = await measureMs(async () => {
      if (enabled) {
        for (const idx of EMBEDDED_INDEXES) {
          await collection.createIndex(idx.spec, { name: idx.name });
        }
      } else {
        const existing = await this.readIndexState(collection);
        for (const idxName of existing) {
          await collection.dropIndex(idxName);
        }
      }
    });

    const indexes = await this.readIndexState(collection);
    return {
      target: this.targetId,
      indexesEnabled: indexes.length > 0,
      durationMs,
      indexes
    };
  }

  async runAggregation(): Promise<AggregationResult> {
    const db = await this.getDb();
    const collection = await this.ensureCollection(db, false);
    const indexes = await this.readIndexState(collection);

    const { result: rows, durationMs } = await measureMs(async () => {
      return collection
        .aggregate<AggregationCategoryRow>([
          { $match: { status: { $in: ['PAID', 'SHIPPED', 'DELIVERED'] } } },
          { $unwind: '$items' },
          {
            $group: {
              _id: '$items.category',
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
