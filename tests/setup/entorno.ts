import { existsSync } from 'node:fs';

// Variables del .env (las que ya existan en el entorno, como en CI, tienen prioridad)
if (existsSync('.env')) {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* sin .env se usan los valores por defecto */
  }
}

process.env.NODE_ENV = 'test';
// Comisión por defecto fija: las pruebas calculan liquidaciones con el 10 %
process.env.COMISION_BODEGA_PORCENTAJE = '10';
process.env.JWT_SECRET ??= 'secreto_solo_para_pruebas';
process.env.JWT_REFRESH_SECRET ??= 'refresh_solo_para_pruebas';

// Las pruebas nunca tocan la base de desarrollo: usan <DB_NAME>_test
const base = process.env.DB_NAME ?? 'backend_db';
process.env.DB_NAME = base.endsWith('_test') ? base : `${base}_test`;

// Y usan la base lógica 15 de Redis, para no mezclar su caché con la de desarrollo
const urlRedis = (process.env.REDIS_URL ?? 'redis://localhost:6379').replace(/\/\d*$/, '');
process.env.REDIS_URL = `${urlRedis}/15`;

// Reintentos rápidos de la cola de notificaciones
process.env.NOTIF_BACKOFF_MS = '50';
process.env.NOTIF_INTENTOS = '3';
