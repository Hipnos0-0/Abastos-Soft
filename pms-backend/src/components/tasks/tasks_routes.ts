// src/components/tasks/tasks_routes.ts
import { Express } from 'express';
import { body } from 'express-validator';
import { TaskController } from './tasks_controller';
import { AttachmentController, uploadSingle } from './attachments_controller';
import { TaskHistoryController } from './history_controller';
import { TaskActivityController } from './activity_controller';
import { TaskEventsController } from './task_events_controller';
import { Priority, Status } from './tasks_entity';
import { validate, validateId } from '../../utils/validator';
import { authorize, requirePermission } from '../../utils/auth_util';
import { Rights } from '../../utils/common';

// Al crear, project_id es obligatorio; al actualizar, es opcional
const buildTaskRules = (isCreate: boolean) => [
  body('name').trim().notEmpty().withMessage('El nombre de la tarea es obligatorio')
    .isLength({ min: 3, max: 30 }).withMessage('El nombre debe contener entre 3 y 30 caracteres'),
  (isCreate ? body('project_id').isUUID() : body('project_id').optional().isUUID())
    .withMessage('project_id debe ser un UUID válido'),
  body('user_id').optional({ values: 'null' }).isUUID().withMessage('user_id debe ser un UUID válido'),
  body('description').optional({ values: 'null' })
    .isLength({ max: 500 }).withMessage('La descripción supera el límite de 500 caracteres'),
  body('estimated_start_time').optional({ values: 'null' })
    .isISO8601().withMessage('La fecha estimada de inicio debe tener un formato ISO8601 válido'),
  body('estimated_end_time').optional({ values: 'null' })
    .isISO8601().withMessage('La fecha estimada de fin debe tener un formato ISO8601 válido')
    .custom((endTime, { req }) => {
      const startTime = req.body.estimated_start_time;
      if (startTime && new Date(endTime) <= new Date(startTime)) {
        throw new Error('La fecha estimada de fin debe ser posterior a la de inicio');
      }
      return true;
    }),
  body('priority').optional().isIn(Object.values(Priority)).withMessage('Prioridad no válida'),
  body('status').optional().isIn(Object.values(Status)).withMessage('Estado no válido')
];

export const validTaskCreate = buildTaskRules(true);
export const validTaskUpdate = buildTaskRules(false);

export class TaskRoutes {
  private baseEndPoint = '/api/tasks';

  constructor(app: Express) {
    const controller = new TaskController();
    const attachments = new AttachmentController();
    const history = new TaskHistoryController();
    const activity = new TaskActivityController();
    const events = new TaskEventsController();

    app.route(`${this.baseEndPoint}/:id/history`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), history.list);

    app.route(`${this.baseEndPoint}/:id/events`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), events.list);

    app.route(`${this.baseEndPoint}/:id/activity`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), activity.list);

    app.route(`${this.baseEndPoint}/:id/undo`)
      .all(validateId)
      .post(authorize, requirePermission(Rights.TASKS.EDIT), history.undo);

    app.route(`${this.baseEndPoint}/:id/attachments`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), attachments.list)
      .post(authorize, requirePermission(Rights.TASKS.EDIT), uploadSingle, attachments.upload);

    app.route(`${this.baseEndPoint}/:id/attachments/:fileId`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), attachments.download)
      .delete(authorize, requirePermission(Rights.TASKS.EDIT), attachments.remove);

    app.route(this.baseEndPoint)
      .get(authorize, requirePermission(Rights.TASKS.GET_ALL), controller.getAllHandler)
      .post(authorize, requirePermission(Rights.TASKS.ADD), validate(validTaskCreate), controller.addHandler);

    app.route(`${this.baseEndPoint}/:id`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.TASKS.GET_DETAILS), controller.getDetailsHandler)
      .put(authorize, requirePermission(Rights.TASKS.EDIT), validate(validTaskUpdate), controller.updateHandler)
      .delete(authorize, requirePermission(Rights.TASKS.DELETE), controller.deleteHandler);
  }
}
