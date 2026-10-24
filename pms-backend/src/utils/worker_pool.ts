// src/utils/worker_pool.ts
import { Worker, WorkerOptions } from 'node:worker_threads';
import EventEmitter from 'node:events';
import path from 'node:path';

export class PoolSaturatedError extends Error {
  constructor(maxQueue: number) {
    super(`La cola del pool está llena (${maxQueue} tareas en espera)`);
    this.name = 'PoolSaturatedError';
  }
}

export class PoolClosedError extends Error {
  constructor() {
    super('El pool de workers está cerrado');
    this.name = 'PoolClosedError';
  }
}

export class PoolUnavailableError extends Error {
  constructor() {
    super('El pool no tiene workers disponibles: todos fallaron al arrancar');
    this.name = 'PoolUnavailableError';
  }
}

export class TaskTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`La tarea superó el tiempo máximo de ${timeoutMs} ms`);
    this.name = 'TaskTimeoutError';
  }
}

export class WorkerCrashedError extends Error {
  constructor(detail: string) {
    super(`El worker terminó de forma inesperada: ${detail}`);
    this.name = 'WorkerCrashedError';
  }
}

export interface WorkerPoolOptions {
  maxQueue: number;
  taskTimeoutMs: number;
  maxConsecutiveFailures: number;
  respawnDelayMs: number;
  workerOptions: WorkerOptions;
}

const DEFAULT_OPTIONS: WorkerPoolOptions = {
  maxQueue: 100,
  taskTimeoutMs: 30_000,
  maxConsecutiveFailures: 5,
  respawnDelayMs: 50,
  workerOptions: {}
};

interface PoolTask {
  taskData: any;
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
}

interface Slot {
  worker: Worker;
  task: PoolTask | null;
  timer: NodeJS.Timeout | null;
  dead: boolean;
}

export interface PoolStats {
  size: number;
  idle: number;
  busy: number;
  queued: number;
  completed: number;
  failed: number;
  respawns: number;
}

export const workerExecArgv = (workerFilePath: string): string[] =>
  path.extname(workerFilePath) === '.ts' ? ['--require', 'ts-node/register'] : [];

export class WorkerPool extends EventEmitter {
  private readonly options: WorkerPoolOptions;
  private slots = new Set<Slot>();
  private idle: Slot[] = [];
  private taskQueue: PoolTask[] = [];
  private closed = false;
  private consecutiveFailures = 0;
  private pendingSpawns = 0;
  private completed = 0;
  private failed = 0;
  private respawns = 0;

  constructor(
    private readonly workerFilePath: string,
    private readonly numberOfThreads: number,
    options: Partial<WorkerPoolOptions> = {}
  ) {
    super();
    if (!Number.isInteger(numberOfThreads) || numberOfThreads < 1) throw new RangeError('numberOfThreads debe ser un entero mayor o igual a 1');
    this.options = { ...DEFAULT_OPTIONS, ...options };

    for (let i = 0; i < numberOfThreads; i++) this.addWorker();
  }

  public runTask(taskData: any): Promise<any> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new PoolClosedError());
      if (this.slots.size === 0 && this.pendingSpawns === 0) return reject(new PoolUnavailableError());
      if (this.taskQueue.length >= this.options.maxQueue) return reject(new PoolSaturatedError(this.options.maxQueue));

      this.taskQueue.push({ taskData, resolve, reject });
      this.processNextTask();
    });
  }

  public stats(): PoolStats {
    const busy = [...this.slots].filter((slot) => slot.task !== null).length;
    return {
      size: this.slots.size,
      idle: this.idle.length,
      busy,
      queued: this.taskQueue.length,
      completed: this.completed,
      failed: this.failed,
      respawns: this.respawns
    };
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;

    for (const task of this.taskQueue.splice(0)) task.reject(new PoolClosedError());
    const slots = [...this.slots];
    for (const slot of slots) {
      this.markDead(slot);
      slot.task?.reject(new PoolClosedError());
      slot.task = null;
    }
    await Promise.all(slots.map((slot) => slot.worker.terminate().catch(() => undefined)));
  }

  private addWorker(): void {
    const worker = new Worker(path.resolve(this.workerFilePath), {
      ...this.options.workerOptions,
      execArgv: this.options.workerOptions.execArgv ?? workerExecArgv(this.workerFilePath)
    });
    worker.unref();
    const slot: Slot = { worker, task: null, timer: null, dead: false };

    worker.on('message', (message) => {
      if (slot.dead) return;
      const task = slot.task;
      this.clearTimer(slot);
      slot.task = null;
      this.consecutiveFailures = 0;

      if (task) {
        if (message && typeof message === 'object' && 'error' in message) {
          this.failed++;
          task.reject(Object.assign(new Error(message.error?.message ?? 'Error en el worker'), { name: message.error?.name ?? 'Error' }));
        } else {
          this.completed++;
          task.resolve(message && typeof message === 'object' && 'result' in message ? message.result : message);
        }
      }
      this.idle.push(slot);
      this.processNextTask();
    });

    worker.on('error', (error) => this.handleFailure(slot, error as Error));
    worker.on('exit', (code) => this.handleFailure(slot, new WorkerCrashedError(`código de salida ${code}`)));

    this.slots.add(slot);
    this.idle.push(slot);
  }

  private handleFailure(slot: Slot, error: Error): void {
    if (slot.dead) return;
    this.markDead(slot);

    const task = slot.task;
    slot.task = null;
    if (task) {
      this.failed++;
      task.reject(error);
    }
    slot.worker.terminate().catch(() => undefined);
    this.emit('workerError', error);

    if (this.closed) return;
    this.consecutiveFailures++;
    if (this.consecutiveFailures >= this.options.maxConsecutiveFailures) {
      if (this.slots.size === 0 && this.pendingSpawns === 0) this.failQueued(new PoolUnavailableError());
      return;
    }

    this.pendingSpawns++;
    const timer = setTimeout(() => {
      this.pendingSpawns--;
      if (this.closed) return;
      this.respawns++;
      this.addWorker();
      this.processNextTask();
    }, this.options.respawnDelayMs * this.consecutiveFailures);
    timer.unref();
  }

  private processNextTask(): void {
    while (this.idle.length > 0 && this.taskQueue.length > 0) {
      const slot = this.idle.pop() as Slot;
      if (slot.dead) continue;

      const task = this.taskQueue.shift() as PoolTask;
      slot.task = task;
      slot.timer = setTimeout(() => this.handleTimeout(slot), this.options.taskTimeoutMs);
      slot.timer.unref();
      try {
        slot.worker.postMessage(task.taskData);
      } catch (error) {
        this.handleFailure(slot, error as Error);
      }
    }
  }

  private handleTimeout(slot: Slot): void {
    if (slot.dead || !slot.task) return;
    const task = slot.task;
    slot.task = null;
    this.markDead(slot);
    this.failed++;
    task.reject(new TaskTimeoutError(this.options.taskTimeoutMs));
    this.emit('taskTimeout');
    slot.worker.terminate().catch(() => undefined);

    if (this.closed) return;
    this.respawns++;
    this.addWorker();
    this.processNextTask();
  }

  private markDead(slot: Slot): void {
    slot.dead = true;
    this.clearTimer(slot);
    this.slots.delete(slot);
    this.idle = this.idle.filter((candidate) => candidate !== slot);
  }

  private clearTimer(slot: Slot): void {
    if (slot.timer) clearTimeout(slot.timer);
    slot.timer = null;
  }

  private failQueued(error: Error): void {
    for (const task of this.taskQueue.splice(0)) task.reject(error);
  }
}
