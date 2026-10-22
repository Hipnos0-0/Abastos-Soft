// src/utils/activity_log.ts
import { Job, Queue, QueueEvents } from 'bullmq';
import { REDIS_CONNECTION } from './notification_util';
import { ActivityEvent } from '../engines/activity_logger_service';

export const ACTIVITY_QUEUE = 'activityQueue';
const DEFAULT_QUERY_TIMEOUT_MS = 5000;
export const MAX_HISTORY_LIMIT = 100;

export interface LogEventJob {
  taskId: string;
  userId: string;
  action: string;
  details?: Record<string, unknown>;
}

export interface HistoryJob {
  taskId: string;
  limit: number;
}

export class ActivityUnavailableError extends Error {
  constructor() {
    super('El servicio de actividad no está disponible');
    this.name = 'ActivityUnavailableError';
  }
}

export class ActivityLog {
  private static queue: Queue | null = null;
  private static events: QueueEvents | null = null;

  public static queryTimeout(): number {
    const configured = Number(process.env.ACTIVITY_QUERY_TIMEOUT_MS);
    return Number.isFinite(configured) && configured > 0 ? configured : DEFAULT_QUERY_TIMEOUT_MS;
  }

  public static enabled(): boolean {
    return process.env.ACTIVITY_LOG !== 'false';
  }

  public static async record(taskId: string, userId: string, action: string, details?: Record<string, unknown>): Promise<void> {
    if (!ActivityLog.enabled() || !taskId || !userId) return;

    try {
      const data: LogEventJob = { taskId, userId, action, ...(details ? { details } : {}) };
      await ActivityLog.getQueue().add('logEvent', data, { attempts: 5, backoff: { type: 'exponential', delay: 1000 }, removeOnComplete: 100, removeOnFail: 500 });
    } catch (error: any) {
      console.error(`[ERROR] No se pudo encolar la actividad (${action}): ${error.message}`);
    }
  }

  public static async history(taskId: string, limit: number = MAX_HISTORY_LIMIT): Promise<ActivityEvent[]> {
    const data: HistoryJob = { taskId, limit: Math.min(Math.max(1, limit), MAX_HISTORY_LIMIT) };
    let job: Job | undefined;
    try {
      job = await ActivityLog.getQueue().add('taskHistory', data, { removeOnComplete: { age: 60 }, removeOnFail: { age: 60 } });
      return (await job.waitUntilFinished(ActivityLog.getEvents(), ActivityLog.queryTimeout())) as ActivityEvent[];
    } catch {
      if (job) await job.remove().catch(() => undefined);
      throw new ActivityUnavailableError();
    }
  }

  public static async close(): Promise<void> {
    await ActivityLog.events?.close();
    await ActivityLog.queue?.close();
    ActivityLog.events = null;
    ActivityLog.queue = null;
  }

  private static getQueue(): Queue {
    if (!ActivityLog.queue) {
      ActivityLog.queue = new Queue(ACTIVITY_QUEUE, {
        connection: { ...REDIS_CONNECTION, enableOfflineQueue: false },
        prefix: process.env.QUEUE_PREFIX || undefined
      });
    }
    return ActivityLog.queue;
  }

  private static getEvents(): QueueEvents {
    if (!ActivityLog.events) {
      ActivityLog.events = new QueueEvents(ACTIVITY_QUEUE, {
        connection: { ...REDIS_CONNECTION },
        prefix: process.env.QUEUE_PREFIX || undefined
      });
    }
    return ActivityLog.events;
  }
}
