// src/components/projects/active_tasks_controller.ts
import { NextFunction, Request, Response } from 'express';
import { DatabaseUtil } from '../../utils/db';
import { TaskTransactionService } from '../tasks/task_transaction_service';
import { presentTask } from '../tasks/tasks_presenter';
import { respondDomainError } from '../../adapters/tasks/task_http';
import { isRetryableTransactionError } from '../../utils/serializable_transaction';
import { TaskNotifications } from '../../utils/task_notifications';
import { ActivityLog } from '../../utils/activity_log';

export class ActiveTasksController {
  public create = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const actorId = req.user?.user_id as string;
      const task = await new TaskTransactionService(new DatabaseUtil().getDataSource())
        .assignTaskWithLimit(String(req.params.id), String(req.body.name ?? ''), String(req.body.user_id ?? ''));

      await TaskNotifications.created(task, actorId);
      await TaskNotifications.assigned(task, actorId);
      await ActivityLog.record(task.task_id, actorId, 'task.created', { name: task.name, projectId: task.project_id, status: task.status });
      res.status(201).json({ statusCode: 201, status: 'success', data: presentTask(task) });
    } catch (error) {
      if (respondDomainError(res, error)) return;
      if (isRetryableTransactionError(error)) {
        res.status(409).json({ statusCode: 409, status: 'error', message: 'La operación entró en conflicto con otra simultánea; intente de nuevo' });
        return;
      }
      next(error);
    }
  };
}
