import { MongoServerError } from 'mongodb';
import {
  type EmbeddedOrder,
  type SchemaValidationBenchmarkResult,
  type SchemaViolationCase,
  iterateEmbeddedOrderChunks
} from '@dbi/shared';
import { mongoManager } from '../db/mongoClient.js';
import { ORDER_JSON_SCHEMA, buildViolationPayloads } from '../repositories/orderSchema.js';
import { measureMs } from './timer.js';

export class SchemaValidationService {
  async runBenchmarkAndViolations(sampleSize = 500): Promise<SchemaValidationBenchmarkResult> {
    const db = await mongoManager.getDb('local');
    const unvalidatedName = 'orders_schema_bench_raw';
    const validatedName = 'orders_schema_bench_validated';

    await Promise.all([
      db.collection(unvalidatedName).drop().catch(() => undefined),
      db.collection(validatedName).drop().catch(() => undefined)
    ]);

    await db.createCollection(unvalidatedName);
    await db.createCollection(validatedName, {
      validator: ORDER_JSON_SCHEMA,
      validationLevel: 'strict',
      validationAction: 'error'
    });

    const sampleDocs = Array.from(iterateEmbeddedOrderChunks(sampleSize, sampleSize, 99))[0] ?? [];

    const { durationMs: unvalidatedInsertMs } = await measureMs(async () => {
      if (sampleDocs.length > 0) {
        await db
          .collection<EmbeddedOrder>(unvalidatedName)
          .insertMany(sampleDocs.map((d) => ({ ...d })), { ordered: false });
      }
    });

    const { durationMs: validatedInsertMs } = await measureMs(async () => {
      if (sampleDocs.length > 0) {
        await db
          .collection<EmbeddedOrder>(validatedName)
          .insertMany(sampleDocs.map((d) => ({ ...d })), { ordered: false });
      }
    });

    const validatedCol = db.collection(validatedName);
    const violationCases: SchemaViolationCase[] = [];

    for (const spec of buildViolationPayloads()) {
      const start = performance.now();
      try {
        await validatedCol.insertOne({ ...spec.payload });
        violationCases.push({
          name: spec.name,
          description: spec.description,
          rejected: false,
          durationMs: Number((performance.now() - start).toFixed(3))
        });
      } catch (err) {
        const isMongoErr = err instanceof MongoServerError;
        violationCases.push({
          name: spec.name,
          description: spec.description,
          rejected: true,
          errorCode: isMongoErr ? err.code : 'UNKNOWN',
          errorMessage: err instanceof Error ? err.message : String(err),
          durationMs: Number((performance.now() - start).toFixed(3))
        });
      }
    }

    const overheadMs = Number((validatedInsertMs - unvalidatedInsertMs).toFixed(3));
    const overheadPercent =
      unvalidatedInsertMs > 0 ? Number(((overheadMs / unvalidatedInsertMs) * 100).toFixed(1)) : 0;

    return {
      validatedInsertMs,
      unvalidatedInsertMs,
      overheadMs,
      overheadPercent,
      sampleSize,
      violationCases
    };
  }
}

export const schemaValidationService = new SchemaValidationService();
