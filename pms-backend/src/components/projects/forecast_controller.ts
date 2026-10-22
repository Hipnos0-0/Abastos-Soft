// src/components/projects/forecast_controller.ts
import { randomInt } from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { DatabaseUtil } from '../../utils/db';
import { ProjectsService } from './projects_service';
import { PgEventStore } from '../../events/pg_event_store';
import { ProjectAnalyticsProjector, replay } from '../../events/stream_processor';
import { DAY_MS, ForecastInput, ForecastResult, MAX_SIMULATIONS, MIN_SAMPLES, cycleTimesDays, runForecast } from '../../analytics/forecast';
import { getAnalyticsPool } from '../../utils/analytics_pool';
import { PoolClosedError, PoolSaturatedError, PoolUnavailableError, TaskTimeoutError } from '../../utils/worker_pool';

export const DEFAULT_SIMULATIONS = 200_000;
export const MIN_SIMULATIONS = 1000;
export const MAX_PARALLELISM = 50;

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

const parseNumber = (value: unknown, fallback: number): number =>
  value === undefined || value === '' ? fallback : Number(value);

export class ForecastController {
  public get = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const projectId = String(req.params.id);
      const simulations = parseNumber(req.query.simulations, DEFAULT_SIMULATIONS);
      const parallelism = parseNumber(req.query.parallelism, 1);
      const seed = parseNumber(req.query.seed, randomInt(0, 2 ** 31));

      if (!Number.isInteger(simulations) || simulations < MIN_SIMULATIONS || simulations > MAX_SIMULATIONS) {
        sendError(res, 400, `simulations debe ser un entero entre ${MIN_SIMULATIONS} y ${MAX_SIMULATIONS}`);
        return;
      }
      if (!Number.isFinite(parallelism) || parallelism < 1 || parallelism > MAX_PARALLELISM) {
        sendError(res, 400, `parallelism debe ser un número entre 1 y ${MAX_PARALLELISM}`);
        return;
      }
      if (!Number.isInteger(seed) || seed < 0 || seed > 2 ** 32 - 1) {
        sendError(res, 400, 'seed debe ser un entero entre 0 y 4294967295');
        return;
      }
      if ((await new ProjectsService().findOne(projectId)).statusCode !== 200) {
        sendError(res, 404, 'Proyecto no encontrado');
        return;
      }

      const events = await new PgEventStore(new DatabaseUtil().getDataSource()).loadProjectStreams(projectId);
      const projector = new ProjectAnalyticsProjector();
      replay(events, projector);
      const remaining = projector.getMetrics(projectId).activeTasks;
      const samples = cycleTimesDays(events);

      if (samples.length < MIN_SAMPLES) {
        sendError(res, 422, `Se requieren al menos ${MIN_SAMPLES} tareas completadas para pronosticar; hay ${samples.length}`);
        return;
      }

      const input: ForecastInput = { samples, remaining, simulations, parallelism, seed };
      const started = Date.now();
      const forecast: ForecastResult = remaining === 0 ? runForecast({ ...input, simulations: MIN_SIMULATIONS }) : await getAnalyticsPool().runTask(input);
      const now = Date.now();
      const at = (days: number) => new Date(now + days * DAY_MS).toISOString();

      res.status(200).json({
        statusCode: 200,
        status: 'success',
        data: {
          projectId,
          remainingTasks: remaining,
          completedSamples: samples.length,
          seed,
          forecast,
          completionDates: { p50: at(forecast.p50Days), p85: at(forecast.p85Days), p95: at(forecast.p95Days) },
          computedInMs: now - started
        }
      });
    } catch (error) {
      if (error instanceof PoolSaturatedError || error instanceof PoolUnavailableError || error instanceof PoolClosedError) {
        res.setHeader('Retry-After', '5');
        sendError(res, 503, 'El servicio de pronósticos está saturado o no disponible; intente de nuevo');
        return;
      }
      if (error instanceof TaskTimeoutError) {
        sendError(res, 504, 'El pronóstico tardó demasiado; reduzca simulations');
        return;
      }
      next(error);
    }
  };
}
