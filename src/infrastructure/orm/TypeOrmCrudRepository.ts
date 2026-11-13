import type { DeepPartial, EntitySchema, ObjectLiteral, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { ConsultaLista, ICrudRepository } from '../../domain/repositories/ICrudRepository';
import { AppError } from '../../application/errors';
import { TypeOrmClient } from './TypeOrmClient';

function traducir(err: unknown): never {
  const codigo =
    typeof err === 'object' && err !== null && 'driverError' in err
      ? (err.driverError as { code?: string } | undefined)?.code
      : undefined;
  if (codigo === '23505') throw new AppError(409, 'Ya existe un registro con ese valor único');
  if (codigo === '23503') throw new AppError(422, 'Referencia a un registro que no existe');
  if (codigo === '23514') throw new AppError(422, 'Un valor no cumple las reglas de integridad');
  if (codigo === '22P02' || codigo === '22003')
    throw new AppError(400, 'Valor con formato inválido');
  throw err;
}

export class TypeOrmCrudRepository<
  T extends ObjectLiteral & { id: number },
> implements ICrudRepository<T> {
  constructor(private readonly esquema: EntitySchema<T>) {}

  private async repo(): Promise<Repository<T>> {
    return (await TypeOrmClient.obtener()).getRepository(this.esquema);
  }

  async listar(consulta: ConsultaLista): Promise<[T[], number]> {
    const repo = await this.repo();
    const consultaSql = repo.createQueryBuilder('e');
    consulta.filtros.forEach((f, i) => {
      const parametro = `f${i}`;
      const valor = f.operador === 'ILIKE' ? `%${String(f.valor)}%` : f.valor;
      consultaSql.andWhere(`e.${f.propiedad} ${f.operador} :${parametro}`, { [parametro]: valor });
    });
    return consultaSql
      .orderBy(`e.${consulta.ordenarPor}`, consulta.orden)
      .addOrderBy('e.id', 'ASC')
      .skip(consulta.saltar)
      .take(consulta.tomar)
      .getManyAndCount();
  }

  async buscarPorId(id: number): Promise<T | null> {
    const repo = await this.repo();
    return repo.createQueryBuilder('e').where('e.id = :id', { id }).getOne();
  }

  async crear(datos: Partial<T>): Promise<T> {
    const repo = await this.repo();
    try {
      return await repo.save(repo.create(datos as DeepPartial<T>));
    } catch (err) {
      return traducir(err);
    }
  }

  async actualizar(id: number, datos: Partial<T>): Promise<void> {
    const repo = await this.repo();
    try {
      await repo.update(id, datos as QueryDeepPartialEntity<T>);
    } catch (err) {
      traducir(err);
    }
  }

  async eliminar(id: number): Promise<void> {
    const repo = await this.repo();
    try {
      await repo.softDelete(id);
    } catch (err) {
      traducir(err);
    }
  }
}
