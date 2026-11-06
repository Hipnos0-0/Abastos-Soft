import type { IncomingMessage, ServerResponse } from 'node:http';
import { enviarJson } from '../http/respuestas';
import { PostgresClient } from '../../infrastructure/database/PostgresClient';
import { RedisClient } from '../../infrastructure/cache/RedisClient';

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
    estado(() => PostgresClient.obtener().query('SELECT 1')),
    estado(() => RedisClient.ping()),
  ]);
  enviarJson(res, 200, {
    status: db === 'up' && redis === 'up' ? 'ok' : 'degraded',
    db,
    redis,
    uptime: Math.round(process.uptime()),
  });
}
