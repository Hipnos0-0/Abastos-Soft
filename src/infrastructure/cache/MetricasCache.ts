import { RedisClient } from './RedisClient';

const CLAVE = 'metricas:cache';

type Redis = NonNullable<Awaited<ReturnType<typeof RedisClient.disponible>>>;

export interface EstadisticasCache {
  hits: number;
  misses: number;
  total: number;
  /** Aciertos / consultas (0 a 1). `null` si todavía no hubo consultas. */
  hitRatio: number | null;
}

/**
 * Contadores globales del Cache-Aside (compartidos por todos los workers del cluster).
 * Se registran sin esperar la respuesta de Redis, así que no añaden latencia a la petición.
 */
export const metricasCache = {
  registrar(redis: Redis, tipo: 'hit' | 'miss'): void {
    redis.hincrby(CLAVE, tipo, 1).catch(() => undefined);
  },

  async leer(): Promise<EstadisticasCache> {
    try {
      const redis = await RedisClient.disponible();
      const datos = redis ? await redis.hgetall(CLAVE) : {};
      const hits = Number(datos['hit'] ?? 0);
      const misses = Number(datos['miss'] ?? 0);
      const total = hits + misses;
      return { hits, misses, total, hitRatio: total === 0 ? null : hits / total };
    } catch {
      return { hits: 0, misses: 0, total: 0, hitRatio: null };
    }
  },
};
