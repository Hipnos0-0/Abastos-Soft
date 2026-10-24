// src/components/tasks/activity_controller.ts
import { NextFunction, Request, Response } from 'express';
import { TasksService } from './tasks_service';
import { ActivityLog, ActivityUnavailableError, MAX_HISTORY_LIMIT } from '../../utils/activity_log';

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

export class TaskActivityController {
  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const taskId = String(req.params.id);
      const requested = Number.parseInt(String(req.query.limit ?? ''), 10);
      const limit = Number.isNaN(requested) ? 50 : Math.min(Math.max(requested, 1), MAX_HISTORY_LIMIT);

      if ((await new TasksService().findOne(taskId)).statusCode !== 200) {
        sendError(res, 404, 'Tarea no encontrada');
        return;
      }

      const events = await ActivityLog.history(taskId, limit);
      res.status(200).json({ statusCode: 200, status: 'success', data: events, meta: { limit, count: events.length } });
    } catch (error) {
      if (error instanceof ActivityUnavailableError) {
        sendError(res, 503, error.message);
        return;
      }
      next(error);
    }
  };
}
