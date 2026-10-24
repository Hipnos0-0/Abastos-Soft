// src/messaging/consumer_support.ts
import { Channel, ConsumeMessage } from 'amqplib';
import { messagingNames } from './rabbitmq_connection';

export const MAX_DELIVERY_RETRIES = 3;
export const RETRY_BASE_DELAY_MS = 1000;

export class PermanentMessageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PermanentMessageError';
  }
}

export interface ConsumeOptions {
  queue: string;
  pattern: string;
  prefetch: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  logLabel: string;
}

export type MessageHandler = (routingKey: string, body: Buffer, message: ConsumeMessage) => Promise<void>;

const originalRoutingKey = (message: ConsumeMessage): string => {
  const original = message.properties.headers?.['x-original-routing-key'];
  return typeof original === 'string' && original.length > 0 ? original : message.fields.routingKey;
};

const retryCountOf = (message: ConsumeMessage): number => {
  const value = Number(message.properties.headers?.['x-retry-count'] ?? 0);
  return Number.isInteger(value) && value >= 0 ? value : 0;
};

export const consumeWithRetry = async (channel: Channel, exchange: string, handler: MessageHandler, options: ConsumeOptions): Promise<string> => {
  const names = messagingNames();
  const maxRetries = options.maxRetries ?? MAX_DELIVERY_RETRIES;
  const baseDelay = options.retryBaseDelayMs ?? RETRY_BASE_DELAY_MS;

  await channel.assertQueue(options.queue, { durable: true, arguments: { 'x-dead-letter-exchange': names.deadLetterExchange } });
  await channel.bindQueue(options.queue, exchange, options.pattern);
  await channel.prefetch(options.prefetch);

  const { consumerTag } = await channel.consume(options.queue, (message) => {
    if (!message) return;

    const routingKey = originalRoutingKey(message);

    void (async () => {
      try {
        await handler(routingKey, message.content, message);
        channel.ack(message);
      } catch (error: any) {
        const attempts = retryCountOf(message);
        if (error instanceof PermanentMessageError || attempts >= maxRetries) {
          console.error(`[${options.logLabel}] Mensaje descartado hacia la cola de mensajes muertos (${routingKey}): ${error.message}`);
          channel.nack(message, false, false);
          return;
        }

        const delay = baseDelay * Math.pow(2, attempts);
        console.error(`[${options.logLabel}] Error al procesar (${routingKey}), reintento ${attempts + 1}/${maxRetries} en ${delay}ms: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, delay));
        channel.sendToQueue(options.queue, message.content, {
          ...message.properties,
          persistent: true,
          headers: { ...message.properties.headers, 'x-retry-count': attempts + 1, 'x-original-routing-key': routingKey }
        });
        channel.ack(message);
      }
    })().catch((error: Error) => console.error(`[${options.logLabel}] Error inesperado en el consumidor: ${error.message}`));
  }, { noAck: false });

  return consumerTag;
};
