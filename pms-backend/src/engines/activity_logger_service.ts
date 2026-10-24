// src/engines/activity_logger_service.ts
import { randomBytes } from 'crypto';
import { Level } from 'level';

export interface ActivityEvent {
  taskId: string;
  userId: string;
  action: string;
  timestamp: string;
  details?: Record<string, unknown>;
}

export interface HistoryOptions {
  limit?: number;
  newestFirst?: boolean;
}

const KEY_END = '\uffff';

export class ActivityLoggerService {
  private db: Level<string, ActivityEvent>;
  private sequence = 0;

  constructor(dbPath: string) {
    this.db = new Level<string, ActivityEvent>(dbPath, { valueEncoding: 'json' });
  }

  public async open(): Promise<void> {
    await this.db.open();
  }

  public async close(): Promise<void> {
    await this.db.close();
  }

  public async logEvent(taskId: string, userId: string, action: string, details?: Record<string, unknown>): Promise<void> {
    if (!taskId || taskId.includes(':')) throw new Error('taskId inválido para el registro de actividad');

    const timestamp = new Date().toISOString();
    this.sequence = (this.sequence + 1) % 1_000_000;
    const key = `event:${taskId}:${timestamp}:${String(this.sequence).padStart(6, '0')}:${randomBytes(2).toString('hex')}`;
    const event: ActivityEvent = { taskId, userId, action, timestamp, ...(details ? { details } : {}) };

    await this.db.put(key, event);
  }

  public async getTaskHistory(taskId: string, options: HistoryOptions = {}): Promise<ActivityEvent[]> {
    if (!taskId || taskId.includes(':')) return [];

    const events: ActivityEvent[] = [];
    for await (const [, value] of this.db.iterator({
      gte: `event:${taskId}:`,
      lte: `event:${taskId}:${KEY_END}`,
      reverse: options.newestFirst === true,
      limit: options.limit ?? -1
    })) {
      events.push(value);
    }
    return events;
  }
}
