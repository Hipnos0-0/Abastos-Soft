// src/utils/base_service.ts
import { Repository, ObjectLiteral } from 'typeorm';

export interface IPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface IApiResponse<T> {
  statusCode: number;
  status: 'success' | 'error';
  data?: T | T[];
  message?: string;
  errors?: any[];
  meta?: IPaginationMeta;
}

export class BaseService<T extends ObjectLiteral> {
  protected repository: Repository<T>;
  protected idField: string;

  // idField: nombre de la clave primaria de la entidad (ej. 'role_id')
  constructor(repository: Repository<T>, idField: string = 'id') {
    this.repository = repository;
    this.idField = idField;
  }

  public async create(data: any): Promise<IApiResponse<T>> {
    try {
      const entity = this.repository.create(data);
      const result = await this.repository.save(entity);
      return { statusCode: 201, status: 'success', data: result };
    } catch (error: any) {
      if (error.code === '23505') { // Error de clave duplicada en PostgreSQL
        return { statusCode: 409, status: 'error', message: error.detail || 'El registro ya existe' };
      }
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }

  public async findAll(queryParams: any = {}): Promise<IApiResponse<T>> {
    try {
      const results = await this.repository.find({ where: queryParams });
      return { statusCode: 200, status: 'success', data: results };
    } catch (error: any) {
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }

  public async findPaginated(queryParams: any, page: number, limit: number): Promise<IApiResponse<T>> {
    try {
      const [results, total] = await this.repository.findAndCount({
        where: queryParams,
        order: { created_at: 'DESC' } as any,
        skip: (page - 1) * limit,
        take: limit
      });
      return {
        statusCode: 200,
        status: 'success',
        data: results,
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) }
      };
    } catch (error: any) {
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }

  public async findOne(id: string): Promise<IApiResponse<T>> {
    try {
      const result = await this.repository.findOne({ where: { [this.idField]: id } as any });
      if (!result) {
        return { statusCode: 404, status: 'error', message: 'Recurso no encontrado' };
      }
      return { statusCode: 200, status: 'success', data: result };
    } catch (error: any) {
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }

  public async update(id: string, data: any): Promise<IApiResponse<T>> {
    try {
      const existing = await this.repository.findOne({ where: { [this.idField]: id } as any });
      if (!existing) {
        return { statusCode: 404, status: 'error', message: 'Recurso no encontrado para actualizar' };
      }
      this.repository.merge(existing, data);
      const updated = await this.repository.save(existing);
      return { statusCode: 200, status: 'success', data: updated };
    } catch (error: any) {
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }

  public async delete(id: string): Promise<IApiResponse<T>> {
    try {
      const result = await this.repository.delete(id);
      if (result.affected === 0) {
        return { statusCode: 404, status: 'error', message: 'Recurso no encontrado para eliminar' };
      }
      return { statusCode: 200, status: 'success', message: 'Registro eliminado exitosamente' };
    } catch (error: any) {
      return { statusCode: 500, status: 'error', message: error.message };
    }
  }
}
