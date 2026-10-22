// src/adapters/tasks/activity_task_events.ts
import { ITaskEvents } from '../../domain/ports';
import { Task } from '../../domain/task';
import { ActivityLog } from '../../utils/activity_log';

export class ActivityTaskEvents implements ITaskEvents {
  public async taskCreated(task: Task, actorId: string): Promise<void> {
    await ActivityLog.record(task.id as string, actorId, 'task.created', { name: task.name, projectId: task.projectId });
  }
}
