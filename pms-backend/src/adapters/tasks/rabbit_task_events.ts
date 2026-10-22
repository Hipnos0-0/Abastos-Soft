// src/adapters/tasks/rabbit_task_events.ts
import { ITaskEvents } from '../../domain/ports';
import { Task } from '../../domain/task';
import { DatabaseUtil } from '../../utils/db';
import { isUuid } from '../../utils/validator';
import { Users } from '../../components/users/users_entity';
import { ProjectMembersStrategy } from '../../notifications/recipient_strategies';
import { EventPublisher, newEventId } from '../../messaging/event_publisher';

export class RabbitTaskEvents implements ITaskEvents {
  constructor(private readonly fallback: ITaskEvents) {}

  public async taskCreated(task: Task, actorId: string): Promise<void> {
    let published = false;
    try {
      const recipients = await new ProjectMembersStrategy().resolve(
        { name: task.name, project_id: task.projectId, user_id: task.assignedUserId },
        actorId
      );
      published = await EventPublisher.publishTaskCreated({
        eventId: newEventId(),
        taskId: task.id as string,
        title: task.name,
        projectId: task.projectId,
        assignedToEmail: await this.emailOf(task.assignedUserId),
        createdAt: (task.createdAt ?? new Date()).toISOString(),
        actorId,
        recipients
      });
    } catch (error: any) {
      console.error(`[ERROR] No se pudo preparar el evento de tarea creada: ${error.message}`);
    }

    if (!published) await this.fallback.taskCreated(task, actorId);
  }

  private async emailOf(userId: string | null): Promise<string | null> {
    if (!userId || !isUuid(userId)) return null;
    const user = await new DatabaseUtil().getRepository(Users).findOne({ where: { user_id: userId }, select: { email: true } });
    return user?.email ?? null;
  }
}
