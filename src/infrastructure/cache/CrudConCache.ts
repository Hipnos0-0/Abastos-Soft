import { createHash } from 'node:crypto';
import type { ConsultaLista, ICrudRepository } from '../../domain/repositories/ICrudRepository';
import { RedisClient } from './RedisClient';

export class CrudConCache<T extends { id: number }> implements ICrudRepository<T> {
  constructor(
    private readonly interno: ICrudRepository<T>,
    private readonly recurso: string,
    private readonly ttlSegundos = 60,
  ) {}

  private get claveVersion(): string {
    return `cache:${this.recurso}:ver`;
  }

  private async version(
    redis: NonNullable<Awaited<ReturnType<typeof RedisClient.disponible>>>,
  ): Promise<string> {
    return (await redis.get(this.claveVersion)) ?? '0';
  }

  async listar(consulta: ConsultaLista): Promise<[T[], number]> {
    const redis = await RedisClient.disponible();
    if (!redis) return this.interno.listar(consulta);
    try {
      const huella = createHash('sha1').update(JSON.stringify(consulta)).digest('hex').slice(0, 16);
      const clave = `cache:${this.recurso}:lista:${await this.version(redis)}:${huella}`;
      const guardado = await redis.get(clave);
      if (guardado) return JSON.parse(guardado) as [T[], number];
      const resultado = await this.interno.listar(consulta);
      await redis.set(clave, JSON.stringify(resultado), 'EX', this.ttlSegundos);
      return resultado;
    } catch {
      return this.interno.listar(consulta);
    }
  }

  async buscarPorId(id: number): Promise<T | null> {
    const redis = await RedisClient.disponible();
    if (!redis) return this.interno.buscarPorId(id);
    try {
      const clave = `cache:${this.recurso}:id:${await this.version(redis)}:${id}`;
      const guardado = await redis.get(clave);
      if (guardado) return JSON.parse(guardado) as T;
      const entidad = await this.interno.buscarPorId(id);
      if (entidad) await redis.set(clave, JSON.stringify(entidad), 'EX', this.ttlSegundos);
      return entidad;
    } catch {
      return this.interno.buscarPorId(id);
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
