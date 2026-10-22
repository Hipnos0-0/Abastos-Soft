// src/components/projects/metrics_controller.ts
import { NextFunction, Request, Response } from 'express';
import { DatabaseUtil } from '../../utils/db';
import { ProjectsService } from './projects_service';
import { PgEventStore } from '../../events/pg_event_store';
import { EVENT_TYPES, ProjectAnalyticsProjector, countByTumblingWindow, replay } from '../../events/stream_processor';

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

export const parseAsOf = (value: unknown): Date | null | undefined => {
  if (value === undefined) return undefined;
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) || !/^\d{4}-\d{2}-\d{2}/.test(String(value)) ? null : parsed;
};

export class ProjectMetricsController {
  public get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      const asOf = parseAsOf(req.query.asOf);
      if (asOf === null) {
        sendError(res, 400, 'asOf debe ser una fecha ISO8601 válida');
        return;
      }

      let windowMinutes: number | undefined;
      if (req.query.windowMinutes !== undefined) {
        windowMinutes = Number(req.query.windowMinutes);
        if (!Number.isInteger(windowMinutes) || windowMinutes < 1 || windowMinutes > 1440) {
          sendError(res, 400, 'windowMinutes debe ser un entero entre 1 y 1440');
          return;
        }
      }

      if ((await new ProjectsService().findOne(projectId)).statusCode !== 200) {
        sendError(res, 404, 'Proyecto no encontrado');
        return;
      }

      const events = await new PgEventStore(new DatabaseUtil().getDataSource()).loadProjectStreams(projectId, asOf ?? undefined);
      const projector = new ProjectAnalyticsProjector();
      const eventsProcessed = replay(events, projector);

      const data: Record<string, unknown> = {
        projectId,
        asOf: asOf ? asOf.toISOString() : null,
        metrics: projector.getMetrics(projectId),
        eventsProcessed
      };
      if (windowMinutes !== undefined) {
        const own = events.filter((event) => event.projectId === projectId);
        data.windows = countByTumblingWindow(own, windowMinutes * 60_000, [EVENT_TYPES.taskCreated, EVENT_TYPES.taskCompleted]);
        data.windowMinutes = windowMinutes;
      }
      res.status(200).json({ statusCode: 200, status: 'success', data });
    } catch (error) {
      if (error instanceof RangeError) {
        sendError(res, 400, error.message);
        return;
      }
      next(error);
    }
  };
}
