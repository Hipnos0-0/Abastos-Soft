import { createHash } from 'node:crypto';
import type { ConsultaLista, ICrudRepository } from '../../domain/repositories/ICrudRepository';
import { RedisClient } from './RedisClient';
import { metricasCache } from './MetricasCache';

export class CrudConCache<T extends { id: number }> implements ICrudRepository<T> {
  constructor(
    private readonly interno: ICrudRepository<T>,
    private readonly recurso: string,
    private readonly ttlSegundos = 60,
  ) {}

  /**
   * Consultas idénticas en curso dentro de este proceso. Si 200 peticiones piden lo mismo
   * mientras la caché está vacía, solo una va a PostgreSQL y las demás esperan su resultado
   * (evita la estampida de caché y protege el pool de conexiones).
   */
  private readonly enVuelo = new Map<string, Promise<unknown>>();

  private async unaSolaVez<R>(clave: string, calcular: () => Promise<R>): Promise<R> {
    const existente = this.enVuelo.get(clave);
    if (existente) return existente as Promise<R>;
    const promesa = calcular().finally(() => this.enVuelo.delete(clave));
    this.enVuelo.set(clave, promesa);
    return promesa;
  }

  private get claveVersion(): string {
    return `cache:${this.recurso}:ver`;
  }

  private async version(
    redis: NonNullable<Awaited<ReturnType<typeof RedisClient.disponible>>>,
  ): Promise<string> {
    return (await redis.get(this.claveVersion)) ?? '0';
  }

  async listar(consulta: ConsultaLista): Promise<[T[], number]> {
    const huella = createHash('sha1').update(JSON.stringify(consulta)).digest('hex').slice(0, 16);
    // Sin Redis (o si falla) se consulta la base, pero igual sin repetir consultas idénticas a la vez
    const sinCache = (): Promise<[T[], number]> =>
      this.unaSolaVez(`directo:lista:${huella}`, () => this.interno.listar(consulta));
    const redis = await RedisClient.disponible();
    if (!redis) return sinCache();
    try {
      const clave = `cache:${this.recurso}:lista:${await this.version(redis)}:${huella}`;
      const guardado = await redis.get(clave);
      if (guardado) {
        metricasCache.registrar(redis, 'hit');
        return JSON.parse(guardado) as [T[], number];
      }
      metricasCache.registrar(redis, 'miss');
      return await this.unaSolaVez(clave, async () => {
        const resultado = await this.interno.listar(consulta);
        await redis.set(clave, JSON.stringify(resultado), 'EX', this.ttlSegundos);
        return resultado;
      });
    } catch {
      return sinCache();
    }
  }

  async buscarPorId(id: number): Promise<T | null> {
    const sinCache = (): Promise<T | null> =>
      this.unaSolaVez(`directo:id:${id}`, () => this.interno.buscarPorId(id));
    const redis = await RedisClient.disponible();
    if (!redis) return sinCache();
    try {
      const clave = `cache:${this.recurso}:id:${await this.version(redis)}:${id}`;
      const guardado = await redis.get(clave);
      if (guardado) {
        metricasCache.registrar(redis, 'hit');
        return JSON.parse(guardado) as T;
      }
      metricasCache.registrar(redis, 'miss');
      return await this.unaSolaVez(clave, async () => {
        const entidad = await this.interno.buscarPorId(id);
        if (entidad) await redis.set(clave, JSON.stringify(entidad), 'EX', this.ttlSegundos);
        return entidad;
      });
    } catch {
      return sinCache();
    }
  }

  async crear(datos: Partial<T>): Promise<T> {
    const creada = await this.interno.crear(datos);
    await this.invalidar();
    return creada;
  }

  async actualizar(id: number, datos: Partial<T>): Promise<void> {
    await this.interno.actualizar(id, datos);
    await this.invalidar();
  }

  async eliminar(id: number): Promise<void> {
    await this.interno.eliminar(id);
    await this.invalidar();
  }

  private async invalidar(): Promise<void> {
    try {
      const redis = await RedisClient.disponible();
      if (redis) await redis.incr(this.claveVersion);
    } catch {
      /* sin Redis no hay nada que invalidar */
    }
  }
}
