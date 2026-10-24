// src/components/projects/projects_routes.ts
import { Express } from 'express';
import { body } from 'express-validator';
import { ProjectController } from './projects_controller';
import { ReportController } from './report_controller';
import { ActiveTasksController } from './active_tasks_controller';
import { ProjectMetricsController } from './metrics_controller';
import { ForecastController } from './forecast_controller';
import { validate, validateId } from '../../utils/validator';
import { authorize, requirePermission } from '../../utils/auth_util';
import { Rights } from '../../utils/common';

// El nombre tiene máximo 30 caracteres porque así lo define la columna en la base de datos
export const validProjectInput = [
  body('name').trim().notEmpty().withMessage('El nombre del proyecto es obligatorio')
    .isLength({ min: 3, max: 30 }).withMessage('El nombre debe contener entre 3 y 30 caracteres'),
  body('description').optional({ values: 'null' })
    .isLength({ max: 500 }).withMessage('La descripción supera el límite de 500 caracteres'),
  body('start_time').optional({ values: 'null' })
    .isISO8601().withMessage('La fecha de inicio debe tener un formato ISO8601 válido'),
  body('end_time').optional({ values: 'null' })
    .isISO8601().withMessage('La fecha de fin debe tener un formato ISO8601 válido')
    .custom((endTime, { req }) => {
      const startTime = req.body.start_time;
      if (startTime && new Date(endTime) <= new Date(startTime)) {
        throw new Error('La fecha de fin debe ser estrictamente posterior a la fecha de inicio');
      }
      return true;
    }),
  body('user_ids').optional().isArray().withMessage('user_ids debe ser un arreglo de UUIDs'),
  body('user_ids.*').optional().isUUID().withMessage('Cada elemento de user_ids debe ser un UUID válido')
];

export const validActiveTask = [
  body('name').trim().notEmpty().withMessage('El nombre de la tarea es obligatorio')
    .isLength({ min: 3, max: 30 }).withMessage('El nombre debe contener entre 3 y 30 caracteres'),
  body('user_id').isUUID().withMessage('user_id debe ser un UUID válido')
];

export class ProjectRoutes {
  private baseEndPoint = '/api/projects';

  constructor(app: Express) {
    const controller = new ProjectController();
    const reports = new ReportController();
    const activeTasks = new ActiveTasksController();
    const metrics = new ProjectMetricsController();
    const forecast = new ForecastController();

    app.route(`${this.baseEndPoint}/:id/report`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.PROJECTS.GET_DETAILS), reports.generate);

    app.route(`${this.baseEndPoint}/:id/forecast`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.PROJECTS.GET_DETAILS), forecast.get);

    app.route(`${this.baseEndPoint}/:id/metrics`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.PROJECTS.GET_DETAILS), metrics.get);

    app.route(`${this.baseEndPoint}/:id/active-tasks`)
      .all(validateId)
      .post(authorize, requirePermission(Rights.TASKS.ADD), validate(validActiveTask), activeTasks.create);

    // Debe ir antes de /:id para que "transaccion-atomica" no se tome como un id
    app.post(`${this.baseEndPoint}/transaccion-atomica`,
      authorize, requirePermission(Rights.PROJECTS.ADD), requirePermission(Rights.TASKS.ADD),
      validate(validProjectInput), controller.addWithDefaultTaskHandler);

    app.route(this.baseEndPoint)
      .get(authorize, requirePermission(Rights.PROJECTS.GET_ALL), controller.getAllHandler)
      .post(authorize, requirePermission(Rights.PROJECTS.ADD), validate(validProjectInput), controller.addHandler);

    app.route(`${this.baseEndPoint}/:id`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.PROJECTS.GET_DETAILS), controller.getDetailsHandler)
      .put(authorize, requirePermission(Rights.PROJECTS.EDIT), validate(validProjectInput), controller.updateHandler)
      .delete(authorize, requirePermission(Rights.PROJECTS.DELETE), controller.deleteHandler);
  }
}
