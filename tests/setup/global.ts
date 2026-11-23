import './entorno';
import { Client } from 'pg';
import Redis from 'ioredis';
import { env } from '../../src/config/env';
import { migrar } from '../../src/infrastructure/database/migrar';
import { PostgresClient } from '../../src/infrastructure/database/PostgresClient';
import { TypeOrmClient } from '../../src/infrastructure/orm/TypeOrmClient';

/** Prepara una base de datos de pruebas limpia (se ejecuta una sola vez antes de todas las pruebas). */
export default async function globalSetup(): Promise<void> {
  const admin = new Client({ ...env.db, database: 'postgres' });
  await admin.connect();
  const existe = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [
    env.db.database,
  ]);
  if (existe.rowCount === 0) await admin.query(`CREATE DATABASE "${env.db.database}"`);
  await admin.end();

  // La bitácora es inmutable (trigger): para empezar limpio se recrean sus tablas
  await PostgresClient.obtener().query(
    'DROP TABLE IF EXISTS audit_logs, eventos_dominio, proyeccion_entradas CASCADE',
  );
  await migrar();
  await TypeOrmClient.sincronizar();
  await PostgresClient.obtener().query(
    `TRUNCATE notificaciones, liquidaciones_productor, ventas, lotes, entradas_consignacion,
              productos_agricolas, productores, usuarios RESTART IDENTITY CASCADE`,
  );
  await PostgresClient.cerrar();

  const redis = new Redis(env.redisUrl, { lazyConnect: true, maxRetriesPerRequest: 1 });
  redis.on('error', () => undefined);
  try {
    await redis.connect();
    await redis.flushdb();
  } catch {
    /* sin Redis las pruebas corren igual, solo que sin caché */
  } finally {
    redis.disconnect();
  }
}
