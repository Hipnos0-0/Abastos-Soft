// src/messaging/domain_events.ts
import { EventPublisher, newEventId } from './event_publisher';
import { rabbitEnabled } from './rabbitmq_connection';

export interface TaskRef {
  task_id: string;
  name: string;
  project_id: string;
}

export class DomainEvents {
  public static async taskStatusChanged(task: TaskRef, from: string, to: string, actorId: string | null): Promise<void> {
    if (!rabbitEnabled()) return;
    await EventPublisher.publishTaskStatusChanged({
      eventId: newEventId(),
      taskId: task.task_id,
      title: task.name,
      projectId: task.project_id,
      from,
      to,
      actorId,
      changedAt: new Date().toISOString()
    });
  }

  public static async taskAssigned(task: TaskRef, from: string | null, to: string | null, actorId: string | null): Promise<void> {
    if (!rabbitEnabled()) return;
    await EventPublisher.publishTaskAssigned({
      eventId: newEventId(),
      taskId: task.task_id,
      title: task.name,
      projectId: task.project_id,
      from,
      to,
      actorId,
      changedAt: new Date().toISOString()
    });
  }
}
