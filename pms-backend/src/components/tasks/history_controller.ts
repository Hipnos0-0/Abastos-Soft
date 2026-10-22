// src/components/tasks/history_controller.ts
import { NextFunction, Request, Response } from 'express';
import { parsePagination } from '../../utils/common';
import { CommandError, CommandManager } from '../../commands/task_commands';
import { TasksService } from './tasks_service';
import { presentHistory, presentResult } from './tasks_presenter';
import { ActivityLog } from '../../utils/activity_log';

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

export class TaskHistoryController {
  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const taskId = String(req.params.id);
      const task = await new TasksService().findOne(taskId);
      if (task.statusCode !== 200) {
        sendError(res, 404, 'Tarea no encontrada');
        return;
      }

      const { page, limit } = parsePagination(req.query);
      const { items, total } = await new CommandManager().history(taskId, page, limit);
      res.status(200).json({
        statusCode: 200,
        status: 'success',
        data: items.map(presentHistory),
        meta: { page, limit, total, totalPages: Math.ceil(total / limit) }
      });
    } catch (error) {
      next(error);
    }
  };

  public undo = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const taskId = String(req.params.id);
      const entry = await new CommandManager().undoLast(taskId);
      const task = presentResult(await new TasksService().findOne(taskId));
      await ActivityLog.record(taskId, req.user?.user_id as string, 'task.undone', { action: entry.action });

      res.status(200).json({
        statusCode: 200,
        status: 'success',
        message: 'Cambio deshecho',
        data: { change: presentHistory(entry), task: task.data }
      });
    } catch (error) {
      if (error instanceof CommandError) {
        sendError(res, error.statusCode, error.message);
        return;
      }
      next(error);
    }
  };
}
