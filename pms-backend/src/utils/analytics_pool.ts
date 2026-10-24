// src/utils/analytics_pool.ts
import path from 'node:path';
import { WorkerPool } from './worker_pool';

export const DEFAULT_ANALYTICS_THREADS = 2;
export const MAX_ANALYTICS_THREADS = 16;

let pool: WorkerPool | null = null;

export const analyticsThreads = (): number => {
  const configured = Number.parseInt(process.env.ANALYTICS_THREADS ?? '', 10);
  return Number.isInteger(configured) && configured >= 1 ? Math.min(configured, MAX_ANALYTICS_THREADS) : DEFAULT_ANALYTICS_THREADS;
};

export const getAnalyticsPool = (): WorkerPool => {
  if (!pool) {
    const timeout = Number.parseInt(process.env.ANALYTICS_TASK_TIMEOUT_MS ?? '', 10);
    pool = new WorkerPool(
      path.join(__dirname, '../workers/analytics_worker' + path.extname(__filename)),
      analyticsThreads(),
      { maxQueue: 50, taskTimeoutMs: Number.isInteger(timeout) && timeout > 0 ? timeout : 30_000 }
    );
  }
  return pool;
};

export const closeAnalyticsPool = async (): Promise<void> => {
  const current = pool;
  pool = null;
  await current?.close();
};
