// src/components/tasks/tasks_controller.ts
import { Request, Response } from 'express';
import { TasksService } from './tasks_service';
import { Priority, Status } from './tasks_entity';
import { isUuid } from '../../utils/validator';
import { parsePagination, pick } from '../../utils/common';
import { TaskNotifications } from '../../utils/task_notifications';
import { Tasks } from './tasks_entity';
import { collectTaskFiles, purgeAttachments } from './attachments';
import { presentResult } from './tasks_presenter';
import { ActivityLog } from '../../utils/activity_log';
import { DomainEvents } from '../../messaging/domain_events';
import { buildCreateTaskUseCase } from '../../infrastructure/composition';
import { presentDomainTask, respondDomainError, toCreateTaskInput } from '../../adapters/tasks/task_http';
import { InvalidTransitionError, TaskStateMachine } from '../../domain/task_state';
import { AssignUserCommand, ChangeStatusCommand, CommandError, CommandManager } from '../../commands/task_commands';

const TASK_FIELDS = [
  'name', 'description', 'project_id', 'user_id', 'estimated_start_time', 'estimated_end_time',
  'actual_start_time', 'actual_end_time', 'priority', 'status'
];

// Filtros permitidos en el listado. Cualquier otro parámetro de la URL se ignora.
const FILTER_FIELDS = ['project_id', 'user_id', 'status', 'priority'];

export class TaskController {
  // Funciones flecha para que 'this' no se pierda al pasarlas a las rutas.
  // El servicio se crea dentro de cada petición, porque la BD no está lista al arrancar.

  public addHandler = async (req: Request, res: Response): Promise<void> => {
    const data = pick(req.body, TASK_FIELDS);
    try {
      const task = await buildCreateTaskUseCase().execute(toCreateTaskInput(data, req.user?.user_id as string));
      res.status(201).json({ statusCode: 201, status: 'success', data: presentDomainTask(task) });
    } catch (error) {
      if (respondDomainError(res, error)) return;
      throw error;
    }
  };

  public getAllHandler = async (req: Request, res: Response): Promise<void> => {
    const filters = pick(req.query as Record<string, any>, FILTER_FIELDS);

    if ((filters.project_id && !isUuid(filters.project_id)) || (filters.user_id && !isUuid(filters.user_id))) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'project_id y user_id deben ser UUID válidos' });
      return;
    }
    if (filters.status && !Object.values(Status).includes(filters.status)) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'Estado no válido' });
      return;
    }
    if (filters.priority && !Object.values(Priority).includes(filters.priority)) {
      res.status(400).json({ statusCode: 400, status: 'error', message: 'Prioridad no válida' });
      return;
    }

    const { page, limit } = parsePagination(req.query);
    const result = await new TasksService().findPaginated(filters, page, limit);
    res.status(result.statusCode).json(presentResult(result));
  };

  public getDetailsHandler = async (req: Request, res: Response): Promise<void> => {
    const result = await new TasksService().findOne(String(req.params.id));
    res.status(result.statusCode).json(presentResult(result));
  };

  public updateHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new TasksService();
    const taskId = String(req.params.id);
    const { status, user_id, ...fields } = pick(req.body, TASK_FIELDS);

    const missing = await service.checkReferences(fields.project_id, user_id);
    if (missing) {
      res.status(missing.statusCode).json(missing);
      return;
    }

    const previous = await service.findOne(taskId);
    if (previous.statusCode === 200 && status !== undefined) {
      try {
        TaskStateMachine.assertTransition((previous.data as Tasks).status, status);
      } catch (error) {
        if (error instanceof InvalidTransitionError) {
          res.status(409).json({ statusCode: 409, status: 'error', message: error.message });
          return;
        }
        throw error;
      }
    }

    const updated = await service.update(taskId, fields);
    if (updated.statusCode !== 200) {
      res.status(updated.statusCode).json(updated);
      return;
    }

    const actorId = req.user?.user_id ?? null;
    const commands = new CommandManager();
    try {
      if (status !== undefined) await commands.run(taskId, actorId, new ChangeStatusCommand(taskId, status));
      if (user_id !== undefined) await commands.run(taskId, actorId, new AssignUserCommand(taskId, user_id));
    } catch (error) {
      if (error instanceof CommandError) {
        res.status(error.statusCode).json({ statusCode: error.statusCode, status: 'error', message: error.message });
        return;
      }
      throw error;
    }

    const result = await service.findOne(taskId);
    if (result.statusCode === 200 && previous.statusCode === 200) {
      const before = previous.data as Tasks;
      const after = result.data as Tasks;

      if (status !== undefined && after.status !== before.status) {
        await TaskNotifications.statusChanged(after, before.status, actorId as string);
        await ActivityLog.record(taskId, actorId as string, 'task.status_changed', { from: before.status, to: after.status });
        await DomainEvents.taskStatusChanged(after, before.status, after.status, actorId);
      }
      if (user_id !== undefined && after.user_id !== before.user_id) {
        await TaskNotifications.assigned(after, actorId as string);
        await ActivityLog.record(taskId, actorId as string, 'task.assigned', { from: before.user_id, to: after.user_id });
        await DomainEvents.taskAssigned(after, before.user_id, after.user_id, actorId);
      }
    }
    res.status(result.statusCode).json(presentResult(result));
  };

  public deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const taskId = String(req.params.id);
    const files = await collectTaskFiles(taskId);
    const result = await new TasksService().delete(taskId);
    if (result.statusCode === 200) {
      await purgeAttachments(files);
      await ActivityLog.record(taskId, req.user?.user_id as string, 'task.deleted');
    }
    res.status(result.statusCode).json(result);
  };
}
