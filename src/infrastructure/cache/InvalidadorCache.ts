import type { IInvalidadorCache } from '../../application/ports/IInvalidadorCache';
import { RedisClient } from './RedisClient';

/**
 * Sube la "versión" de cada recurso en Redis (la misma que usa CrudConCache),
 * de modo que las listas y detalles cacheados dejan de usarse. Sin Redis no hace nada.
 */
export class InvalidadorCache implements IInvalidadorCache {
  async invalidar(recursos: string[]): Promise<void> {
    try {
      const redis = await RedisClient.disponible();
      if (!redis) return;
      await Promise.all(recursos.map((recurso) => redis.incr(`cache:${recurso}:ver`)));
    } catch {
      /* si Redis falla, la caché vence sola por TTL */
    }
  }
}
