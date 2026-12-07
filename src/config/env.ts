import os from 'node:os';

function requerida(nombre: string): string {
  const valor = process.env[nombre];
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}`);
  return valor;
}

/** Lee un porcentaje (0 a 100) desde el entorno; si no está definido usa el valor por defecto. */
function porcentaje(nombre: string, porDefecto: number): number {
  const texto = process.env[nombre];
  if (texto === undefined || texto.trim() === '') return porDefecto;
  const valor = Number(texto);
  if (!Number.isFinite(valor) || valor < 0 || valor > 100) {
    throw new Error(`${nombre} debe ser un número entre 0 y 100`);
  }
  return valor;
}

/** Lee un entero positivo desde el entorno; si no está definido usa el valor por defecto. */
function entero(nombre: string, porDefecto: number): number {
  const texto = process.env[nombre];
  if (texto === undefined || texto.trim() === '') return porDefecto;
  const valor = Number(texto);
  if (!Number.isInteger(valor) || valor < 1) {
    throw new Error(`${nombre} debe ser un entero mayor o igual a 1`);
  }
  return valor;
}

/** Hilos del pool de reportes: uno menos que los núcleos (mínimo 1, máximo 4) salvo que se indique. */
const hilosPorDefecto = Math.max(1, Math.min(4, os.cpus().length - 1));

export const env = {
  port: Number(process.env.PORT ?? 3000),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgrespassword',
    database: process.env.DB_NAME ?? 'backend_db',
    /**
     * Conexiones máximas por pool y por proceso. Cada worker del cluster abre dos pools (pg y
     * TypeORM), así que por defecto se reparten ~80 conexiones entre todos para no pasar del
     * límite de 100 de PostgreSQL aunque haya muchos núcleos.
     */
    poolMax: entero(
      'DB_POOL_MAX',
      Math.max(2, Math.min(10, Math.floor(80 / (os.cpus().length * 2)))),
    ),
  },
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  /** Comisión que cobra la bodega por defecto (%). Cada liquidación puede indicar otra. */
  comisionBodegaPorcentaje: porcentaje('COMISION_BODEGA_PORCENTAJE', 10),
  /** Reportes analíticos: límites, caché y pool de Worker Threads. */
  reportes: {
    maxVentas: entero('REPORTES_MAX_VENTAS', 100_000),
    cacheTtlSegundos: entero('REPORTES_CACHE_TTL_SEGUNDOS', 60),
    hilos: entero('REPORTES_HILOS', hilosPorDefecto),
    timeoutMs: entero('REPORTES_TIMEOUT_MS', 60_000),
  },
  /** Cola asíncrona de notificaciones (BullMQ sobre Redis). */
  notificaciones: {
    intentos: entero('NOTIF_INTENTOS', 5),
    backoffMs: entero('NOTIF_BACKOFF_MS', 1000),
    concurrencia: entero('NOTIF_CONCURRENCIA', 5),
  },
  loginLimite: {
    maxIntentos: entero('LOGIN_MAX_INTENTOS', 5),
    ventanaSegundos: entero('LOGIN_VENTANA_SEGUNDOS', 60),
  },
  jwt: {
    secret: requerida('JWT_SECRET'),
    refreshSecret: requerida('JWT_REFRESH_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  },
};
