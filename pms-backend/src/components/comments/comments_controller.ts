// src/components/comments/comments_controller.ts
import { Request, Response } from 'express';
import { BaseService } from '../../utils/base_service';
import { DatabaseUtil } from '../../utils/db';
import { Comments } from './comments_entity';
import { TasksService } from '../tasks/tasks_service';
import { isUuid } from '../../utils/validator';
import { parsePagination, pick } from '../../utils/common';
import { TaskNotifications } from '../../utils/task_notifications';
import { Tasks } from '../tasks/tasks_entity';
import { ActivityLog } from '../../utils/activity_log';

class CommentsService extends BaseService<Comments> {
  constructor() {
    super(new DatabaseUtil().getRepository(Comments), 'comment_id');
  }
}

const EDITABLE_FIELDS = ['comment', 'supported_files'];

export class CommentController {
  // Funciones flecha para que 'this' no se pierda al pasarlas a las rutas.

  public addHandler = async (req: Request, res: Response): Promise<void> => {
    const taskExists = await new TasksService().findOne(req.body.task_id);
    if (taskExists.statusCode !== 200) {
      res.status(404).json({ statusCode: 404, status: 'error', message: 'Tarea no encontrada' });
      return;
    }

    // El autor siempre es el usuario autenticado, nunca un valor enviado por el cliente
    const data = { ...pick(req.body, ['task_id', ...EDITABLE_FIELDS]), user_id: req.user?.user_id };
    const result = await new CommentsService().create(data);
    if (result.statusCode === 201) {
      await TaskNotifications.commented(taskExists.data as Tasks, String(req.body.comment), req.user?.user_id as string);
      await ActivityLog.record(String(req.body.task_id), req.user?.user_id as string, 'comment.created');
    }
    res.status(result.statusCode).json(result);
  };

  public getAllHandler = async (req: Request, res: Response): Promise<void> => {
    const filters = pick(req.query as Record<string, any>, ['task_id']);
    if (filters.task_id && !isUuid(filters.task_id)) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'task_id debe ser un UUID válido' });
      return;
    }

    const { page, limit } = parsePagination(req.query);
    const result = await new CommentsService().findPaginated(filters, page, limit);
    res.status(result.statusCode).json(result);
  };

  public getDetailsHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new CommentsService().findOne(String(req.params.id));
    res.status(result.statusCode).json(result);
  };

  public updateHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new CommentsService().update(String(req.params.id), pick(req.body, EDITABLE_FIELDS));
    res.status(result.statusCode).json(result);
  };

  public deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new CommentsService().delete(String(req.params.id));
    res.status(result.statusCode).json(result);
  };
}
