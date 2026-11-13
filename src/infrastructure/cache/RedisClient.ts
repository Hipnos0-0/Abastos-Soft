import Redis from 'ioredis';
import { env } from '../../config/env';

export class RedisClient {
  private static instancia: Redis | null = null;
  private static lruConfigurado = false;

  private constructor() {}

  static obtener(): Redis {
    if (!RedisClient.instancia) {
      const cliente = new Redis(env.redisUrl, {
        lazyConnect: true,
        maxRetriesPerRequest: 1,
        enableOfflineQueue: false,
      });
      cliente.on('error', () => {});
      RedisClient.instancia = cliente;
    }
    return RedisClient.instancia;
  }

  static async ping(): Promise<void> {
    const cliente = RedisClient.obtener();
    if (cliente.status === 'wait') await cliente.connect();
    await cliente.ping();
  }

  static async disponible(): Promise<Redis | null> {
    const cliente = RedisClient.obtener();
    if (cliente.status === 'wait') {
      await Promise.race([
        cliente.connect(),
        new Promise((resolver) => setTimeout(resolver, 800)),
      ]).catch(() => undefined);
    }
    if (cliente.status !== 'ready') return null;
    await RedisClient.configurarLru(cliente);
    return cliente;
  }

  private static async configurarLru(cliente: Redis): Promise<void> {
    if (RedisClient.lruConfigurado) return;
    RedisClient.lruConfigurado = true;
    try {
      await cliente.config('SET', 'maxmemory', '64mb');
      await cliente.config('SET', 'maxmemory-policy', 'allkeys-lru');
    } catch {
      return;
    }
  }
}
