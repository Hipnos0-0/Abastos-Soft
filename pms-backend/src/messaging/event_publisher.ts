// src/messaging/event_publisher.ts
import { randomUUID } from 'crypto';
import { RabbitMQConnection } from './rabbitmq_connection';

export const ROUTING_KEYS = {
  taskCreated: 'task.event.created',
  taskStatusChanged: 'task.event.status_changed',
  taskAssigned: 'task.event.assigned'
} as const;

export const PUBLISH_TIMEOUT_MS = 5000;

export interface TaskCreatedEvent {
  eventId: string;
  taskId: string;
  title: string;
  projectId: string;
  assignedToEmail: string | null;
  createdAt: string;
  actorId: string | null;
  recipients: string[];
}

export interface TaskStatusChangedEvent {
  eventId: string;
  taskId: string;
  title: string;
  projectId: string;
  from: string;
  to: string;
  actorId: string | null;
  changedAt: string;
}

export interface TaskAssignedEvent {
  eventId: string;
  taskId: string;
  title: string;
  projectId: string;
  from: string | null;
  to: string | null;
  actorId: string | null;
  changedAt: string;
}

export type DomainEventPayload = { eventId: string } & Record<string, unknown>;

export const newEventId = (): string => randomUUID();

export class EventPublisher {
  public static async publish(routingKey: string, event: DomainEventPayload): Promise<boolean> {
    try {
      const rabbit = RabbitMQConnection.getInstance();
      const channel = await rabbit.connect();
      const payload = Buffer.from(JSON.stringify(event));

      const confirmed = new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('El broker no confirmó el evento a tiempo')), PUBLISH_TIMEOUT_MS);
        channel.publish(
          rabbit.EXCHANGE_NAME,
          routingKey,
          payload,
          { persistent: true, contentType: 'application/json', messageId: event.eventId, type: routingKey, timestamp: Math.floor(Date.now() / 1000) },
          (error) => {
            clearTimeout(timer);
            if (error) reject(error);
            else resolve();
          }
        );
      });

      await confirmed;
      console.log(`[Publisher] Evento publicado (${routingKey}): ${event.eventId}`);
      return true;
    } catch (error: any) {
      console.error(`[Publisher] No se pudo publicar el evento (${routingKey}): ${error.message}`);
      return false;
    }
  }

  public static publishTaskCreated(event: TaskCreatedEvent): Promise<boolean> {
    return EventPublisher.publish(ROUTING_KEYS.taskCreated, { ...event });
  }

  public static publishTaskStatusChanged(event: TaskStatusChangedEvent): Promise<boolean> {
    return EventPublisher.publish(ROUTING_KEYS.taskStatusChanged, { ...event });
  }

  public static publishTaskAssigned(event: TaskAssignedEvent): Promise<boolean> {
    return EventPublisher.publish(ROUTING_KEYS.taskAssigned, { ...event });
  }
}
