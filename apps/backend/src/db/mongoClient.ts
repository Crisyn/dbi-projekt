import { Db, MongoClient } from 'mongodb';
import { config } from '../config.js';

export type MongoOrigin = 'local' | 'cloud';

export class MongoConnectionManager {
  private localClient: MongoClient | null = null;
  private cloudClient: MongoClient | null = null;

  isCloudConfigured(): boolean {
    return config.mongodbAtlasUri.length > 0;
  }

  async getDb(origin: MongoOrigin): Promise<Db> {
    if (origin === 'cloud') {
      if (!this.isCloudConfigured()) {
        throw new Error('MONGODB_ATLAS_URI is not configured in .env');
      }
      if (!this.cloudClient) {
        this.cloudClient = new MongoClient(config.mongodbAtlasUri, {
          serverSelectionTimeoutMS: 5000
        });
        await this.cloudClient.connect();
      }
      return this.cloudClient.db(config.mongodbAtlasDbName);
    }

    if (!this.localClient) {
      this.localClient = new MongoClient(config.mongodbUri, {
        serverSelectionTimeoutMS: 5000
      });
      await this.localClient.connect();
    }
    return this.localClient.db(config.mongodbDbName);
  }

  async ping(origin: MongoOrigin): Promise<{ ok: boolean; error?: string }> {
    try {
      const db = await this.getDb(origin);
      await db.admin().ping();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async closeAll(): Promise<void> {
    await Promise.all([
      this.localClient?.close().catch(() => undefined),
      this.cloudClient?.close().catch(() => undefined)
    ]);
    this.localClient = null;
    this.cloudClient = null;
  }
}

export const mongoManager = new MongoConnectionManager();
