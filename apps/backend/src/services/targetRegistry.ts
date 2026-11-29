import type { TargetId } from '@dbi/shared';
import { mongoManager } from '../db/mongoClient.js';
import { EmbeddedOrderRepository } from '../repositories/embeddedOrderRepo.js';
import type { PersistenceTarget } from '../repositories/mongoTarget.js';
import { ORDER_JSON_SCHEMA } from '../repositories/orderSchema.js';
import { ReferencingOrderRepository } from '../repositories/referencingOrderRepo.js';

export type MongoTargetId = Exclude<TargetId, 'relational'>;

const embeddedRepo = new EmbeddedOrderRepository(
  () => mongoManager.getDb('local'),
  'orders_embedded',
  'mongo-embedded',
  'MongoDB Embedded (Local)'
);

const referencingRepo = new ReferencingOrderRepository(() => mongoManager.getDb('local'));

const validatedRepo = new EmbeddedOrderRepository(
  () => mongoManager.getDb('local'),
  'orders_validated',
  'mongo-validated',
  'MongoDB JSON Schema Validated',
  ORDER_JSON_SCHEMA
);

const cloudRepo = new EmbeddedOrderRepository(
  () => mongoManager.getDb('cloud'),
  'orders_embedded',
  'mongo-cloud',
  'MongoDB Atlas (Cloud)',
  undefined,
  () => mongoManager.isCloudConfigured()
);

export const mongoTargets: Record<MongoTargetId, PersistenceTarget> = {
  'mongo-embedded': embeddedRepo,
  'mongo-referencing': referencingRepo,
  'mongo-validated': validatedRepo,
  'mongo-cloud': cloudRepo
};

export function isMongoTarget(target: string): target is MongoTargetId {
  return target in mongoTargets;
}

export function getMongoTarget(target: MongoTargetId): PersistenceTarget {
  return mongoTargets[target];
}
