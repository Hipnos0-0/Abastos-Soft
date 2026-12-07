import type { IncomingMessage, ServerResponse } from 'node:http';
import { enviarJson } from '../http/respuestas';
import { env } from '../../config/env';
import { PostgresClient } from '../../infrastructure/database/PostgresClient';
import { RedisClient } from '../../infrastructure/cache/RedisClient';
import { consultasSistema } from '../../infrastructure/database/ConsultasSistema';
import { metricasCache } from '../../infrastructure/cache/MetricasCache';
import { autenticar, requerirRol } from '../middlewares/auth';

async function estado(prueba: () => Promise<unknown>): Promise<'up' | 'down'> {
  try {
    await Promise.race([
      prueba(),
      new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('timeout')), 1500)),
    ]);
    return 'up';
  } catch {
    return 'down';
  }
}

export async function health(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  const [db, redis] = await Promise.all([
    estado(() => consultasSistema.ping()),
    estado(() => RedisClient.ping()),
  ]);
  enviarJson(res, 200, {
    status: db === 'up' && redis === 'up' ? 'ok' : 'degraded',
    db,
    redis,
    uptime: Math.round(process.uptime()),
  });
}

/**
 * GET /api/v1/metricas (administrador). Estado del pool de PostgreSQL y aciertos de la caché:
 * lo usa la prueba de pico de k6 para comprobar que el sistema aguanta sin saturarse.
 */
export async function metricas(req: IncomingMessage, res: ServerResponse): Promise<void> {
  requerirRol(autenticar(req), 'administrador_bodega');
  const pool = PostgresClient.obtener();
  const [{ activas, maximas }, cache] = await Promise.all([
    consultasSistema.conexiones(),
    metricasCache.leer(),
  ]);
  enviarJson(res, 200, {
    proceso: process.pid,
    uptime: Math.round(process.uptime()),
    postgres: {
      conexionesActivas: activas,
      conexionesMaximas: maximas,
      usoPorcentaje: Math.round((activas / maximas) * 1000) / 10,
      pool: {
        total: pool.totalCount,
        ociosas: pool.idleCount,
        esperando: pool.waitingCount,
        maximo: env.db.poolMax,
      },
    },
    cache,
  });
}
