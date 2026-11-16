import type { DeepPartial, EntitySchema, ObjectLiteral, Repository } from 'typeorm';
import type { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import type { ConsultaLista, ICrudRepository } from '../../domain/repositories/ICrudRepository';
import { TypeOrmClient } from './TypeOrmClient';
import { traducirErrorPostgres } from './errores';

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
      return traducirErrorPostgres(err);
    }
  }

  async actualizar(id: number, datos: Partial<T>): Promise<void> {
    const repo = await this.repo();
    try {
      await repo.update(id, datos as QueryDeepPartialEntity<T>);
    } catch (err) {
      traducirErrorPostgres(err);
    }
  }

  async eliminar(id: number): Promise<void> {
    const repo = await this.repo();
    try {
      await repo.softDelete(id);
    } catch (err) {
      traducirErrorPostgres(err);
    }
  }
}
