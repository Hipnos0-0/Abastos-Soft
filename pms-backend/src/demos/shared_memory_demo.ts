// src/demos/shared_memory_demo.ts
import { Worker, isMainThread, workerData } from 'node:worker_threads';
import { workerExecArgv } from '../utils/worker_pool';

interface CounterJob {
  buffer: SharedArrayBuffer;
  increments: number;
  atomic: boolean;
}

const COUNTER = 0;
const READY = 1;
const GO = 2;

export const incrementSharedCounter = async (initial: number, threads: number, increments: number, atomic: boolean = true): Promise<number> => {
  const buffer = new SharedArrayBuffer(12);
  const shared = new Int32Array(buffer);
  shared[COUNTER] = initial;

  const job: CounterJob = { buffer, increments, atomic };
  const finished = Array.from({ length: threads }, () => new Promise<void>((resolve, reject) => {
    const worker = new Worker(__filename, { workerData: job, execArgv: workerExecArgv(__filename) });
    worker.once('error', reject);
    worker.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`El worker terminó con código ${code}`))));
  }));

  while (Atomics.load(shared, READY) < threads) await new Promise((resolve) => setTimeout(resolve, 5));
  Atomics.store(shared, GO, 1);
  Atomics.notify(shared, GO);

  await Promise.all(finished);
  return Atomics.load(shared, COUNTER);
};

if (!isMainThread) {
  const { buffer, increments, atomic } = workerData as CounterJob;
  const shared = new Int32Array(buffer);

  Atomics.add(shared, READY, 1);
  Atomics.wait(shared, GO, 0);

  for (let i = 0; i < increments; i++) {
    if (atomic) Atomics.add(shared, COUNTER, 1);
    else shared[COUNTER] = shared[COUNTER] + 1;
  }
}

if (isMainThread && require.main === module) {
  incrementSharedCounter(100, 1, 50).then((value) => console.log(`Valor final tras el worker: ${value}`));
}
