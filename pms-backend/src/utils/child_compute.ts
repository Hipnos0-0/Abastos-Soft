// src/utils/child_compute.ts
import { Serializable, fork } from 'node:child_process';
import path from 'node:path';

export class ChildTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`El proceso hijo superó el tiempo máximo de ${timeoutMs} ms`);
    this.name = 'ChildTimeoutError';
  }
}

export class ChildCrashedError extends Error {
  constructor(detail: string) {
    super(`El proceso hijo terminó sin responder: ${detail}`);
    this.name = 'ChildCrashedError';
  }
}

export interface ChildComputeOptions {
  timeoutMs?: number;
}

export const runInChildProcess = <T>(scriptPath: string, data: Serializable, options: ChildComputeOptions = {}): Promise<T> => {
  const timeoutMs = options.timeoutMs ?? 30_000;
  const execArgv = path.extname(scriptPath) === '.ts' ? ['--require', 'ts-node/register'] : [];

  return new Promise<T>((resolve, reject) => {
    const child = fork(scriptPath, [], { execArgv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let settled = false;

    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (child.connected) child.disconnect();
      if (child.exitCode === null) child.kill();
      action();
    };

    const timer = setTimeout(() => finish(() => reject(new ChildTimeoutError(timeoutMs))), timeoutMs);

    child.once('message', (message: any) => {
      if (message && typeof message === 'object' && 'error' in message) {
        finish(() => reject(Object.assign(new Error(message.error?.message ?? 'Error en el proceso hijo'), { name: message.error?.name ?? 'Error' })));
      } else {
        finish(() => resolve((message && typeof message === 'object' && 'resultado' in message ? message.resultado : message) as T));
      }
    });
    child.once('error', (error) => finish(() => reject(error)));
    child.once('exit', (code, signal) => finish(() => reject(new ChildCrashedError(`código ${code}, señal ${signal}`))));
    child.send(data);
  });
};
