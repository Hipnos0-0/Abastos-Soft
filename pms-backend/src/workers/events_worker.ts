// src/workers/events_worker.ts
import 'dotenv/config';
import path from 'path';
import { CacheUtil } from '../utils/cache_util';
import { SimpleLogEngine } from '../engines/simple_log_engine';
import { RabbitMQConnection, rabbitEnabled } from '../messaging/rabbitmq_connection';
import { startNotificationConsumer } from '../messaging/notification_consumer';
import { DEFAULT_AUDIT_LOG_PATH, startAuditConsumer } from '../messaging/audit_consumer';

const only = process.argv.find((argument) => argument.startsWith('--only='))?.split('=')[1];

const start = async (): Promise<void> => {
  if (!rabbitEnabled()) {
    console.log('[EventsWorker] RABBITMQ_URL no está definido; no hay nada que consumir.');
    process.exit(0);
  }
  if (only && only !== 'notification' && only !== 'audit') {
    throw new Error(`Valor inválido para --only: ${only}. Use notification o audit`);
  }

  const rabbit = RabbitMQConnection.getInstance();
  await rabbit.connect();
  rabbit.onClose((error) => {
    console.error(`[EventsWorker] Se perdió la conexión con RabbitMQ${error ? `: ${error.message}` : ''}. Saliendo para que el supervisor reinicie el proceso.`);
    process.exit(1);
  });

  let engine: SimpleLogEngine | null = null;
  if (!only || only === 'notification') {
    new CacheUtil();
    await startNotificationConsumer();
  }
  if (!only || only === 'audit') {
    engine = new SimpleLogEngine(path.resolve(process.env.AUDIT_LOG_PATH || DEFAULT_AUDIT_LOG_PATH));
    await startAuditConsumer(engine);
  }

  const shutdown = async () => {
    rabbit.onClose(() => undefined);
    await rabbit.close();
    engine?.close();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
};

start().catch((error) => {
  console.error(`[EventsWorker] No se pudo iniciar: ${error.message}`);
  process.exit(1);
});
