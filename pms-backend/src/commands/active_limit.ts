// src/commands/active_limit.ts
import { EntityManager } from 'typeorm';
import { Status, Tasks } from '../components/tasks/tasks_entity';
import { ConflictError } from '../domain/errors';

export const DEFAULT_MAX_ACTIVE_TASKS = 5;

export const maxActiveTasks = (): number => {
  const configured = Number.parseInt(process.env.MAX_ACTIVE_TASKS_PER_PROJECT ?? '', 10);
  return Number.isInteger(configured) && configured > 0 ? configured : DEFAULT_MAX_ACTIVE_TASKS;
};

export const assertActiveCapacity = async (manager: EntityManager, projectId: string): Promise<void> => {
  const limit = maxActiveTasks();
  const active = await manager.count(Tasks, { where: { project_id: projectId, status: Status.InProgress } });
  if (active >= limit) {
    throw new ConflictError(`Límite alcanzado: el proyecto ya posee ${limit} tareas activas en progreso.`);
  }
};
