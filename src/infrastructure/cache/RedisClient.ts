import Redis from 'ioredis';
import { env } from '../../config/env';

export class RedisClient {
  private static instancia: Redis | null = null;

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
}
