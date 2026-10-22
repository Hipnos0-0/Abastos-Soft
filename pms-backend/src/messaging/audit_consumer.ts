// src/messaging/audit_consumer.ts
import { randomUUID } from 'crypto';
import { Channel } from 'amqplib';
import { SimpleLogEngine } from '../engines/simple_log_engine';
import { RabbitMQConnection, messagingNames } from './rabbitmq_connection';
import { ConsumeOptions, MessageHandler, consumeWithRetry } from './consumer_support';

export const DEFAULT_AUDIT_LOG_PATH = './data/audit/events.log';

export interface AuditRecord {
  routingKey: string;
  receivedAt: string;
  event: unknown;
}

export const handleAuditEvent = async (routingKey: string, body: Buffer, messageId: string | undefined, engine: SimpleLogEngine): Promise<void> => {
  const text = body.toString('utf-8');
  let event: unknown;
  try {
    event = JSON.parse(text);
  } catch {
    event = { raw: text };
  }

  const key = messageId || (event as any)?.eventId || `raw:${randomUUID()}`;
  const record: AuditRecord = { routingKey, receivedAt: new Date().toISOString(), event };
  await engine.set(String(key), JSON.stringify(record));
  console.log(`[AuditWorker] [LOG - ${routingKey}]: ${text}`);
};

export async function startAuditConsumer(engine: SimpleLogEngine, overrides: Partial<ConsumeOptions> = {}): Promise<{ channel: Channel; consumerTag: string }> {
  const rabbit = RabbitMQConnection.getInstance();
  const channel = await rabbit.createConsumerChannel();
  const names = messagingNames();
  const handler: MessageHandler = (routingKey, body, message) => handleAuditEvent(routingKey, body, message.properties.messageId, engine);

  const consumerTag = await consumeWithRetry(channel, rabbit.EXCHANGE_NAME, handler, {
    queue: names.auditQueue,
    pattern: '#',
    prefetch: 20,
    logLabel: 'AuditWorker',
    ...overrides
  });
  console.log(`[AuditWorker] Escuchando todos los eventos en la cola '${names.auditQueue}'...`);
  return { channel, consumerTag };
}
