// src/app.ts
import express, { Express, NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import compression from 'compression';
import rateLimit from 'express-rate-limit';
import { RedisStore } from 'rate-limit-redis';
import IORedis from 'ioredis';
import { Routes } from './routes';
import { REDIS_CONNECTION } from './utils/notification_util';
import { mountQueueBoard } from './monitor/queue_board';

const buildRateLimiter = () => {
  const client = new IORedis({ ...REDIS_CONNECTION, commandTimeout: 1000, maxRetriesPerRequest: 1 });
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: Number(process.env.RATE_LIMIT_MAX) || 100,
    passOnStoreError: true,
    store: new RedisStore({
      prefix: process.env.RATE_LIMIT_PREFIX || 'rl:',
      sendCommand: (command: string, ...args: string[]) => client.call(command, ...args) as Promise<any>
    }),
    message: { statusCode: 429, status: 'error', message: 'Demasiadas solicitudes desde esta IP, intente más tarde.' }
  });
};

export const createApp = (): Express => {
  const app: Express = express();

  app.use(helmet());
  app.use(compression());
  if (process.env.NODE_ENV !== 'test') {
    app.use('/api', buildRateLimiter());
  }

  app.use(express.urlencoded({ extended: false, limit: '10kb' }));
  app.use(express.json({ limit: '10kb' }));

  app.get('/ping', (req: Request, res: Response) => {
    res.send('pong');
  });

  new Routes(app);
  mountQueueBoard(app);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const error: any = new Error(`Ruta no encontrada: ${req.originalUrl}`);
    error.statusCode = 404;
    next(error);
  });

  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(err);

    const statusCode = err.statusCode || err.status || 500;
    const isDevelopment = process.env.NODE_ENV === 'development';
    if (statusCode >= 500) console.error(`[ERROR] ${err.stack}`);

    res.status(statusCode).json({
      statusCode,
      status: 'error',
      message: statusCode >= 500 && !isDevelopment ? 'Error interno del servidor' : err.message,
      ...(isDevelopment && { stack: err.stack })
    });
  });

  return app;
};
