import cors from '@fastify/cors';
import Fastify, { type FastifyInstance } from 'fastify';
import { mongoManager } from './db/mongoClient.js';
import { registerApiRoutes } from './routes/apiRoutes.js';

export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  await app.register(cors, { origin: true });
  await registerApiRoutes(app);

  app.addHook('onClose', async () => {
    await mongoManager.closeAll();
  });

  return app;
}
