// src/adapters/tasks/notification_task_events.ts
import { ITaskEvents } from '../../domain/ports';
import { Task } from '../../domain/task';
import { TaskNotifications } from '../../utils/task_notifications';

export class NotificationTaskEvents implements ITaskEvents {
  public taskCreated(task: Task, actorId: string): Promise<void> {
    return TaskNotifications.created({ name: task.name, project_id: task.projectId, user_id: task.assignedUserId }, actorId);
  }
}
