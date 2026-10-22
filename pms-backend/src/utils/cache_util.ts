// src/utils/cache_util.ts
import * as redis from 'redis';

export class CacheUtil {
  // Tiempo de vida de cada entrada, para que un cambio hecho fuera de la API no quede en caché para siempre
  public static readonly TTL_SECONDS = 60 * 60;

  // disableOfflineQueue: si Redis no responde, la operación falla de inmediato y el controlador usa PostgreSQL
  private static client = redis.createClient({
    url: process.env.REDIS_URL || 'redis://127.0.0.1:6379',
    disableOfflineQueue: true
  });

  private static connection: Promise<void> | null = null;

  constructor() {
    // Se conecta y registra el listener una sola vez aunque se instancie CacheUtil varias veces
    if (!CacheUtil.connection) {
      // Muestra en consola los errores de conexión (si se omite, no se ven)
      CacheUtil.client.on('error', (err) => {
        console.error('Error de Cliente Redis:', err.message);
      });

      CacheUtil.connection = CacheUtil.client.connect().then(
        () => { console.log('Conectado exitosamente a Redis Server'); },
        (err) => { console.error(`Error al conectar cliente Redis: ${err}`); }
      );
    }
  }

  // Sin Redis disponible, cada operación se omite al instante. multi() ignora disableOfflineQueue
  // y tardaría ~1 s en fallar por cada petición.
  private static get available(): boolean {
    return CacheUtil.client.isReady;
  }

  /**
   * Recupera una entidad almacenada en caché mediante RedisJSON
   */
  public static async get(cacheName: string, key: string): Promise<any | null> {
    if (!CacheUtil.available) return null;
    try {
      return await CacheUtil.client.json.get(`${cacheName}:${key}`);
    } catch (err) {
      console.error(`Error al obtener clave ${cacheName}:${key} de caché: ${err}`);
      return null;
    }
  }

  /**
   * Almacena una entidad en caché utilizando el namespace especificado
   */
  public static async set(cacheName: string, key: string, value: any): Promise<boolean> {
    const cacheKey = `${cacheName}:${key}`;
    if (!CacheUtil.available) return false;
    try {
      await CacheUtil.client.multi()
        .json.set(cacheKey, '$', value)
        .expire(cacheKey, CacheUtil.TTL_SECONDS)
        .exec();
      return true;
    } catch (err) {
      console.error(`Error al guardar clave ${cacheKey} en caché: ${err}`);
      return false;
    }
  }

  /**
   * Elimina una clave de la caché (Invalidación)
   */
  public static async remove(cacheName: string, key: string): Promise<void> {
    if (!CacheUtil.available) return;
    try {
      await CacheUtil.client.del(`${cacheName}:${key}`);
    } catch (err) {
      console.error(`Error al eliminar clave ${cacheName}:${key} de caché: ${err}`);
    }
  }
}
