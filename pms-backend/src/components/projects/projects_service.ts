// src/components/projects/projects_service.ts
import { randomUUID } from 'crypto';
import { BaseService, IApiResponse } from '../../utils/base_service';
import { DatabaseUtil } from '../../utils/db';
import { Projects } from './projects_entity';
import { Tasks, Priority, Status } from '../tasks/tasks_entity';

export class ProjectsService extends BaseService<Projects> {
  constructor() {
    super(new DatabaseUtil().getRepository(Projects), 'project_id');
  }

  // Búsqueda por nombre con parámetros enlazados: el texto del usuario nunca se concatena a la consulta
  public async findByName(search: string | undefined, page: number, limit: number): Promise<IApiResponse<Projects>> {
    try {
      const qb = this.repository.createQueryBuilder('project').orderBy('project.created_at', 'DESC');
      if (search) {
        qb.andWhere('project.name ILIKE :search', { search: `%${search}%` });
      }
      const [results, total] = await qb.skip((page - 1) * limit).take(limit).getManyAndCount();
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

  // Crea el proyecto y su tarea inicial en una sola transacción: si falla una, se revierte todo
  public async createWithDefaultTask(data: any, creatorId: string): Promise<IApiResponse<Projects>> {
    const queryRunner = new DatabaseUtil().getDataSource().createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      const project = await queryRunner.manager.save(Projects, { ...data, user_ids: [creatorId] });

      await queryRunner.manager.save(Tasks, {
        // El nombre de tarea es único en la tabla, por eso lleva un sufijo aleatorio (máximo 30 caracteres)
        name: `Tarea inicial ${randomUUID().slice(0, 12)}`,
        description: 'Tarea generada automáticamente al crear el proyecto',
        project_id: project.project_id,
        user_id: creatorId,
        priority: Priority.Medium,
        status: Status.NotStarted
      });

      await queryRunner.commitTransaction();
      return { statusCode: 201, status: 'success', data: project };
    } catch (error: any) {
      await queryRunner.rollbackTransaction();
      if (error.code === '23505') {
        return { statusCode: 409, status: 'error', message: error.detail || 'El registro ya existe' };
      }
      return { statusCode: 500, status: 'error', message: error.message };
    } finally {
      await queryRunner.release();
    }
  }
}
