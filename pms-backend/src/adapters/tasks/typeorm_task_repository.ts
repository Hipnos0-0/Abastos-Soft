// src/adapters/tasks/typeorm_task_repository.ts
import { Repository } from 'typeorm';
import { ITaskRepository } from '../../domain/ports';
import { Task } from '../../domain/task';
import { ConflictError } from '../../domain/errors';
import { Tasks } from '../../components/tasks/tasks_entity';
import { isUuid } from '../../utils/validator';

const toDomain = (row: Tasks): Task => Task.restore({
  id: row.task_id,
  name: row.name,
  description: row.description ?? null,
  projectId: row.project_id,
  assignedUserId: row.user_id ?? null,
  estimatedStart: row.estimated_start_time ?? null,
  estimatedEnd: row.estimated_end_time ?? null,
  actualStart: row.actual_start_time ?? null,
  actualEnd: row.actual_end_time ?? null,
  priority: row.priority,
  status: row.status,
  createdAt: row.created_at,
  updatedAt: row.updated_at
});

export class TypeOrmTaskRepository implements ITaskRepository {
  constructor(private readonly repository: Repository<Tasks>) {}

  public async save(task: Task): Promise<Task> {
    const data = task.snapshot();
    try {
      const saved = await this.repository.save(this.repository.create({
        task_id: data.id ?? undefined,
        name: data.name,
        description: data.description as string,
        project_id: data.projectId,
        user_id: data.assignedUserId,
        estimated_start_time: data.estimatedStart,
        estimated_end_time: data.estimatedEnd,
        actual_start_time: data.actualStart,
        actual_end_time: data.actualEnd,
        priority: data.priority,
        status: data.status
      }));
      return toDomain(await this.repository.findOneByOrFail({ task_id: saved.task_id }));
    } catch (error: any) {
      if (error?.code === '23505') throw new ConflictError('Ya existe una tarea con ese nombre');
      throw error;
    }
  }

  public async findById(id: string): Promise<Task | null> {
    if (!isUuid(id)) return null;
    const row = await this.repository.findOneBy({ task_id: id });
    return row ? toDomain(row) : null;
  }

  public async findByProjectId(projectId: string): Promise<Task[]> {
    if (!isUuid(projectId)) return [];
    const rows = await this.repository.find({ where: { project_id: projectId }, order: { created_at: 'ASC' } });
    return rows.map(toDomain);
  }
}
