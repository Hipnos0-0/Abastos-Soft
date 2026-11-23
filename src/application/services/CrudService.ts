import type { Filtro, ICrudRepository, Orden } from '../../domain/repositories/ICrudRepository';
import { AppError } from '../errors';

export interface Pagina<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  pagination: { page: number; limit: number; total: number; totalPages: number };
}

export interface ConsultaPaginada {
  page: number;
  limit: number;
  filtros: Filtro[];
  ordenarPor: string;
  orden: Orden;
}

export class CrudService<T extends { id: number }> {
  constructor(
    private readonly repositorio: ICrudRepository<T>,
    private readonly nombre: string,
  ) {}

  async listar(consulta: ConsultaPaginada): Promise<Pagina<T>> {
    const { page, limit } = consulta;
    const [data, total] = await this.repositorio.listar({
      saltar: (page - 1) * limit,
      tomar: limit,
      filtros: consulta.filtros,
      ordenarPor: consulta.ordenarPor,
      orden: consulta.orden,
    });
    const totalPages = Math.max(1, Math.ceil(total / limit));
    return { data, page, limit, total, totalPages, pagination: { page, limit, total, totalPages } };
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
