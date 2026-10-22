// src/workers/email_worker.ts
import 'dotenv/config';
import { Queue, UnrecoverableError, Worker } from 'bullmq';
import { DEAD_LETTER_QUEUE, EMAIL_QUEUE, REDIS_CONNECTION } from '../utils/notification_util';
import { processEmailJob } from './email_processor';

const deadLetterQueue = new Queue(DEAD_LETTER_QUEUE, { connection: REDIS_CONNECTION });

const worker = new Worker(EMAIL_QUEUE, (job) => processEmailJob(job), {
  connection: { ...REDIS_CONNECTION, maxRetriesPerRequest: null },
  concurrency: 5
});

worker.on('failed', async (job, error) => {
  console.error(`[ERROR] Job ${job?.id} falló en el intento ${job?.attemptsMade}: ${error.message}`);

  const exhausted = job && (error instanceof UnrecoverableError || job.attemptsMade >= (job.opts.attempts ?? 1));
  if (job && exhausted) {
    await deadLetterQueue.add('emailFailed', {
      original: job.data,
      reason: error.message,
      attempts: job.attemptsMade,
      failedAt: new Date().toISOString()
    });
    console.error(`[DLQ] Job ${job.id} movido a '${DEAD_LETTER_QUEUE}'`);
  }
});

const shutdown = async () => {
  await worker.close();
  await deadLetterQueue.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

console.log(`[OK] Worker de correos escuchando la cola '${EMAIL_QUEUE}'`);
