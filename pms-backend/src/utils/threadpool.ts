// src/utils/threadpool.ts
import os from 'node:os';

export const MIN_THREADPOOL_SIZE = 4;
export const MAX_THREADPOOL_SIZE = 1024;

export const configureThreadPool = (env: NodeJS.ProcessEnv = process.env): number => {
  const raw = env.UV_THREADPOOL_SIZE ?? '';
  const configured = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (Number.isInteger(configured) && configured >= 1 && configured <= MAX_THREADPOOL_SIZE) return configured;

  const size = Math.min(MAX_THREADPOOL_SIZE, Math.max(MIN_THREADPOOL_SIZE, os.availableParallelism()));
  env.UV_THREADPOOL_SIZE = String(size);
  return size;
};

configureThreadPool();
