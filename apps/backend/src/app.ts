import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Pool } from 'pg';
import { mongoManager } from './db/mongoClient.js';
import { createPool, ensureSchema } from './db/relationalDatabase.js';
import { registerApiRoutes } from './routes/apiRoutes.js';
import { registerRelationalRoutes } from './routes/relationalRoutes.js';
import { BenchmarkService } from './services/benchmarkService.js';
import { RelationalAdapter } from './services/relationalAdapter.js';

export async function buildApp(pool: Pool = createPool()): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  await ensureSchema(pool);
  const relationalAdapter = new RelationalAdapter(pool);
  const benchmarkService = new BenchmarkService(relationalAdapter);
  await registerApiRoutes(app, relationalAdapter, benchmarkService);
  await registerRelationalRoutes(app, pool);

  app.addHook('onClose', async () => {
    await Promise.all([mongoManager.closeAll(), pool.end()]);
  });

  return app;
}
