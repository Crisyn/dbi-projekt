import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, '../../../.env') });

export const config = {
  port: Number(process.env.PORT ?? 4000),
  mongodbUri: process.env.MONGODB_URI ?? 'mongodb://localhost:27018/dbi_ecommerce',
  mongodbDbName: process.env.MONGODB_DB_NAME ?? 'dbi_ecommerce',
  mongodbAtlasUri: (process.env.MONGODB_ATLAS_URI ?? '').trim(),
  mongodbAtlasDbName: process.env.MONGODB_ATLAS_DB_NAME ?? 'dbi_ecommerce',
  databaseUrl: process.env.DATABASE_URL ?? 'postgresql://dbi:dbi_secret@localhost:5433/dbi_ecommerce'
};
