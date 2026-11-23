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

export const env = {
  port: Number(process.env.PORT ?? 3000),
  db: {
    host: process.env.DB_HOST ?? 'localhost',
    port: Number(process.env.DB_PORT ?? 5432),
    user: process.env.DB_USER ?? 'postgres',
    password: process.env.DB_PASSWORD ?? 'postgrespassword',
    database: process.env.DB_NAME ?? 'backend_db',
  },
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6379',
  /** Comisión que cobra la bodega por defecto (%). Cada liquidación puede indicar otra. */
  comisionBodegaPorcentaje: porcentaje('COMISION_BODEGA_PORCENTAJE', 10),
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
