// src/messaging/rabbitmq_connection.ts
import amqp, { Channel, ChannelModel, ConfirmChannel } from 'amqplib';

export const DEFAULT_RABBITMQ_URL = 'amqp://localhost:5672';

export const rabbitEnabled = (): boolean => !!process.env.RABBITMQ_URL;

export const messagingNames = () => {
  const prefix = process.env.RABBITMQ_PREFIX ?? '';
  return {
    exchange: `${prefix}pms_events_exchange`,
    deadLetterExchange: `${prefix}pms_events_dlx`,
    deadLetterQueue: `${prefix}pms_events_dead_letter`,
    notificationQueue: `${prefix}notification_service_queue`,
    auditQueue: `${prefix}audit_service_queue`
  };
};

export class RabbitMQConnection {
  private static instance: RabbitMQConnection | null = null;
  private connection: ChannelModel | null = null;
  private channel: ConfirmChannel | null = null;
  private pending: Promise<ConfirmChannel> | null = null;
  private closeListeners: Array<(error?: Error) => void> = [];

  private constructor() {}

  public static getInstance(): RabbitMQConnection {
    if (!RabbitMQConnection.instance) {
      RabbitMQConnection.instance = new RabbitMQConnection();
    }
    return RabbitMQConnection.instance;
  }

  public get EXCHANGE_NAME(): string {
    return messagingNames().exchange;
  }

  public isConnected(): boolean {
    return this.channel !== null;
  }

  public onClose(listener: (error?: Error) => void): void {
    this.closeListeners.push(listener);
  }

  public async connect(url: string = process.env.RABBITMQ_URL || DEFAULT_RABBITMQ_URL): Promise<ConfirmChannel> {
    if (this.channel) return this.channel;
    if (!this.pending) {
      this.pending = this.open(url).finally(() => {
        this.pending = null;
      });
    }
    return this.pending;
  }

  public async createConsumerChannel(): Promise<Channel> {
    await this.connect();
    return (this.connection as ChannelModel).createChannel();
  }

  public async close(): Promise<void> {
    const connection = this.connection;
    this.reset();
    this.closeListeners = [];
    await connection?.close().catch(() => undefined);
  }

  private async open(url: string): Promise<ConfirmChannel> {
    let connection: ChannelModel | null = null;
    try {
      connection = await amqp.connect(url);
      connection.on('error', (error: Error) => console.error(`[RabbitMQ] Error de conexión: ${error.message}`));
      connection.on('close', (error?: Error) => {
        if (this.connection !== connection) return;
        this.reset();
        for (const listener of this.closeListeners) listener(error);
      });

      const channel = await connection.createConfirmChannel();
      channel.on('error', (error: Error) => console.error(`[RabbitMQ] Error de canal: ${error.message}`));
      channel.on('close', () => {
        if (this.channel === channel) this.channel = null;
      });
      await RabbitMQConnection.declareTopology(channel);

      this.connection = connection;
      this.channel = channel;
      return channel;
    } catch (error: any) {
      await connection?.close().catch(() => undefined);
      console.error(`[RabbitMQ] Error al conectar con el broker: ${error.message}`);
      throw error;
    }
  }

  private static async declareTopology(channel: Channel): Promise<void> {
    const names = messagingNames();
    await channel.assertExchange(names.exchange, 'topic', { durable: true });
    await channel.assertExchange(names.deadLetterExchange, 'fanout', { durable: true });
    await channel.assertQueue(names.deadLetterQueue, { durable: true });
    await channel.bindQueue(names.deadLetterQueue, names.deadLetterExchange, '');
  }

  private reset(): void {
    this.connection = null;
    this.channel = null;
  }
}
