// src/components/tasks/tasks_service.ts
import { BaseService, IApiResponse } from '../../utils/base_service';
import { DatabaseUtil } from '../../utils/db';
import { Tasks } from './tasks_entity';
import { ProjectsService } from '../projects/projects_service';
import { UsersService } from '../users/users_service';

export class TasksService extends BaseService<Tasks> {
  constructor() {
    super(new DatabaseUtil().getRepository(Tasks), 'task_id');
  }

  // Devuelve un error 404 si el proyecto o el usuario asignado no existen; null si todo está bien
  public async checkReferences(projectId?: string, userId?: string | null): Promise<IApiResponse<Tasks> | null> {
    if (projectId && (await new ProjectsService().findOne(projectId)).statusCode !== 200) {
      return { statusCode: 404, status: 'error', message: 'Proyecto no encontrado' };
    }
    if (userId && (await new UsersService().findOne(userId)).statusCode !== 200) {
      return { statusCode: 404, status: 'error', message: 'Usuario asignado no encontrado' };
    }
    return null;
  }
}
