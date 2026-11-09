import type { ICrudRepository } from '../../domain/repositories/ICrudRepository';
import { AppError } from '../errors';

export interface Pagina<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export class CrudService<T extends { id: number }> {
  constructor(
    private readonly repositorio: ICrudRepository<T>,
    private readonly nombre: string,
  ) {}

  async listar(page: number, limit: number): Promise<Pagina<T>> {
    const [data, total] = await this.repositorio.listar((page - 1) * limit, limit);
    return { data, page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
  }

  async obtener(id: number): Promise<T> {
    const entidad = await this.repositorio.buscarPorId(id);
    if (!entidad) throw new AppError(404, `${this.nombre} no encontrado`);
    return entidad;
  }

  crear(datos: Partial<T>): Promise<T> {
    return this.repositorio.crear(datos);
  }

  async actualizar(id: number, datos: Partial<T>): Promise<T> {
    if (Object.keys(datos).length === 0) {
      throw new AppError(400, 'Debes enviar al menos un campo para actualizar');
    }
    await this.obtener(id);
    await this.repositorio.actualizar(id, datos);
    return this.obtener(id);
  }

  async eliminar(id: number): Promise<void> {
    await this.obtener(id);
    await this.repositorio.eliminar(id);
  }
}
