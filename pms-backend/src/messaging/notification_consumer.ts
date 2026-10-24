// src/messaging/notification_consumer.ts
import { Channel } from 'amqplib';
import { CacheUtil } from '../utils/cache_util';
import { NotificationUtil, escapeHtml } from '../utils/notification_util';
import { RabbitMQConnection, messagingNames } from './rabbitmq_connection';
import { ROUTING_KEYS, TaskCreatedEvent } from './event_publisher';
import { ConsumeOptions, MessageHandler, PermanentMessageError, consumeWithRetry } from './consumer_support';

export const PROCESSED_EVENTS_CACHE = 'ProcessedEvent';

export interface NotificationDeps {
  enqueueEmails: (recipients: string[], subject: string, html: string) => Promise<void>;
  wasProcessed: (eventId: string) => Promise<boolean>;
  markProcessed: (eventId: string) => Promise<void>;
}

export const defaultNotificationDeps = (): NotificationDeps => ({
  enqueueEmails: (recipients, subject, html) => NotificationUtil.enqueueEmails(recipients, subject, html),
  wasProcessed: async (eventId) => (await CacheUtil.get(PROCESSED_EVENTS_CACHE, eventId)) !== null,
  markProcessed: async (eventId) => {
    await CacheUtil.set(PROCESSED_EVENTS_CACHE, eventId, { processedAt: new Date().toISOString() });
  }
});

const parseTaskCreated = (body: Buffer): TaskCreatedEvent => {
  let event: any;
  try {
    event = JSON.parse(body.toString('utf-8'));
  } catch {
    throw new PermanentMessageError('El mensaje no es JSON válido');
  }

  const textFields = ['eventId', 'taskId', 'title', 'projectId'];
  if (!event || typeof event !== 'object' || textFields.some((field) => typeof event[field] !== 'string' || event[field].length === 0)) {
    throw new PermanentMessageError('Evento task.event.created inválido: faltan eventId, taskId, title o projectId');
  }
  if (!Array.isArray(event.recipients) || event.recipients.some((recipient: unknown) => typeof recipient !== 'string')) {
    throw new PermanentMessageError('Evento task.event.created inválido: recipients debe ser una lista de correos');
  }
  return event as TaskCreatedEvent;
};

export const handleNotificationEvent = async (routingKey: string, body: Buffer, deps: NotificationDeps): Promise<void> => {
  if (routingKey !== ROUTING_KEYS.taskCreated) return;

  const event = parseTaskCreated(body);
  if (event.recipients.length === 0) return;
  if (await deps.wasProcessed(event.eventId)) return;

  await deps.enqueueEmails(
    event.recipients,
    `Nueva tarea creada: ${event.title}`,
    `<p>Se ha creado la tarea <b>${escapeHtml(event.title)}</b> en un proyecto en el que participas.</p>`
  );
  await deps.markProcessed(event.eventId);
  console.log(`[NotificationWorker] Correo encolado para ${event.recipients.length} destinatario(s) por la tarea '${event.title}'`);
};

export async function startNotificationConsumer(deps: NotificationDeps = defaultNotificationDeps(), overrides: Partial<ConsumeOptions> = {}): Promise<{ channel: Channel; consumerTag: string }> {
  const rabbit = RabbitMQConnection.getInstance();
  const channel = await rabbit.createConsumerChannel();
  const names = messagingNames();
  const handler: MessageHandler = (routingKey, body) => handleNotificationEvent(routingKey, body, deps);

  const consumerTag = await consumeWithRetry(channel, rabbit.EXCHANGE_NAME, handler, {
    queue: names.notificationQueue,
    pattern: 'task.event.*',
    prefetch: 1,
    logLabel: 'NotificationWorker',
    ...overrides
  });
  console.log(`[NotificationWorker] Escuchando eventos en la cola '${names.notificationQueue}'...`);
  return { channel, consumerTag };
}
