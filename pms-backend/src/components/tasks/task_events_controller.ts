// src/components/tasks/task_events_controller.ts
import { NextFunction, Request, Response } from 'express';
import { DatabaseUtil } from '../../utils/db';
import { PgEventStore } from '../../events/pg_event_store';
import { reconstructTaskState } from '../../events/stream_processor';
import { parseAsOf } from '../projects/metrics_controller';

const MAX_EVENTS = 500;
const DEFAULT_EVENTS = 100;

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

export class TaskEventsController {
  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const taskId = String(req.params.id);
      const asOf = parseAsOf(req.query.asOf);
      if (asOf === null) {
        sendError(res, 400, 'asOf debe ser una fecha ISO8601 válida');
        return;
      }

      const requested = req.query.limit === undefined ? DEFAULT_EVENTS : Number.parseInt(String(req.query.limit), 10);
      const limit = Number.isNaN(requested) ? DEFAULT_EVENTS : Math.min(Math.max(requested, 1), MAX_EVENTS);
      const afterSeq = req.query.afterSeq === undefined ? undefined : Number.parseInt(String(req.query.afterSeq), 10);
      if (afterSeq !== undefined && (Number.isNaN(afterSeq) || afterSeq < 0)) {
        sendError(res, 400, 'afterSeq debe ser un entero mayor o igual a 0');
        return;
      }

      const store = new PgEventStore(new DatabaseUtil().getDataSource());
      const page = await store.loadAggregateStream(taskId, { asOf: asOf ?? undefined, afterSeq, limit });
      if (page.length === 0 && (await store.loadAggregateStream(taskId, { limit: 1 })).length === 0) {
        sendError(res, 404, 'Tarea no encontrada');
        return;
      }

      const full = afterSeq === undefined ? page : await store.loadAggregateStream(taskId, { asOf: asOf ?? undefined });
      res.status(200).json({
        statusCode: 200,
        status: 'success',
        data: {
          taskId,
          asOf: asOf ? asOf.toISOString() : null,
          state: reconstructTaskState(full),
          events: page.map((event) => ({
            sequence: event.sequence,
            eventId: event.eventId,
            eventType: event.eventType,
            timestamp: event.timestamp,
            payload: event.payload
          }))
        },
        meta: { limit, count: page.length, nextAfterSeq: page.length === limit ? page[page.length - 1].sequence : null }
      });
    } catch (error) {
      next(error);
    }
  };
}
