// src/workers/activity_worker.ts
import 'dotenv/config';
import path from 'path';
import { Worker } from 'bullmq';
import { REDIS_CONNECTION } from '../utils/notification_util';
import { ACTIVITY_QUEUE } from '../utils/activity_log';
import { ActivityLoggerService } from '../engines/activity_logger_service';
import { processActivityJob } from './activity_processor';

const dbPath = path.resolve(process.env.ACTIVITY_DB_PATH || './data/activity');

const start = async (): Promise<void> => {
  const service = new ActivityLoggerService(dbPath);
  await service.open();

  const worker = new Worker(ACTIVITY_QUEUE, (job) => processActivityJob(job, service), {
    connection: { ...REDIS_CONNECTION, maxRetriesPerRequest: null },
    concurrency: 10
  });

  worker.on('failed', (job, error) => {
    console.error(`[ERROR] Actividad job ${job?.id} (${job?.name}) falló en el intento ${job?.attemptsMade}: ${error.message}`);
  });

  const shutdown = async () => {
    await worker.close();
    await service.close();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  console.log(`[OK] Worker de actividad escuchando la cola '${ACTIVITY_QUEUE}' (LevelDB en ${dbPath})`);
};

start().catch((error) => {
  console.error(`[ERROR] No se pudo iniciar el worker de actividad: ${error.message}`);
  process.exit(1);
});
