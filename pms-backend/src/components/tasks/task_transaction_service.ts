// src/components/tasks/task_transaction_service.ts
import { DataSource } from 'typeorm';
import { Status, Tasks } from './tasks_entity';
import { Projects } from '../projects/projects_entity';
import { Users } from '../users/users_entity';
import { Task } from '../../domain/task';
import { ConflictError, NotFoundError } from '../../domain/errors';
import { TaskStateMachine } from '../../domain/task_state';
import { assertActiveCapacity } from '../../commands/active_limit';
import { DEFAULT_RETRY_OPTIONS, RetryOptions, runSerializable } from '../../utils/serializable_transaction';
import { isUuid } from '../../utils/validator';

export class TaskTransactionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly retry: RetryOptions = { ...DEFAULT_RETRY_OPTIONS, maxRetries: 5, initialDelayMs: 50 }
  ) {}

  public async assignTaskWithLimit(projectId: string, name: string, assignedUserId: string): Promise<Tasks> {
    const draft = Task.create({ name, projectId, assignedUserId });

    return runSerializable(this.dataSource, async (manager) => {
      if (!isUuid(projectId) || !(await manager.exists(Projects, { where: { project_id: projectId } }))) {
        throw new NotFoundError('Proyecto no encontrado');
      }
      if (!isUuid(assignedUserId) || !(await manager.exists(Users, { where: { user_id: assignedUserId } }))) {
        throw new NotFoundError('Usuario asignado no encontrado');
      }

      await assertActiveCapacity(manager, projectId);

      const started = TaskStateMachine.transition(
        TaskStateMachine.initialStatus(),
        Status.InProgress,
        { actual_start_time: null, actual_end_time: null }
      );
      try {
        return await manager.save(manager.create(Tasks, {
          name: draft.name,
          project_id: projectId,
          user_id: assignedUserId,
          status: started.status,
          actual_start_time: started.dates.actual_start_time,
          actual_end_time: started.dates.actual_end_time
        }));
      } catch (error: any) {
        if (error?.code === '23505') throw new ConflictError('Ya existe una tarea con ese nombre');
        throw error;
      }
    }, this.retry);
  }
}
