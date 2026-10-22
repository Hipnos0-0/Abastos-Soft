// src/workers/analytics_worker.ts
import { parentPort } from 'node:worker_threads';
import { ForecastInput, runForecast } from '../analytics/forecast';

if (!parentPort) throw new Error('analytics_worker debe ejecutarse como worker thread');
const port = parentPort;

port.on('message', (job: ForecastInput) => {
  try {
    port.postMessage({ result: runForecast(job) });
  } catch (error: any) {
    port.postMessage({ error: { name: error?.name ?? 'Error', message: error?.message ?? String(error) } });
  }
});
