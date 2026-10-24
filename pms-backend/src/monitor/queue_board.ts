// src/monitor/queue_board.ts
import { Express, NextFunction, Request, Response } from 'express';
import { timingSafeEqual } from 'crypto';
import { Queue } from 'bullmq';
import { createBullBoard } from '@bull-board/api';
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter';
import { ExpressAdapter } from '@bull-board/express';
import { DEAD_LETTER_QUEUE, EMAIL_QUEUE, REDIS_CONNECTION } from '../utils/notification_util';

const BOARD_PATH = '/admin/queues';

const safeEqual = (a: string, b: string): boolean => {
  const bufferA = Buffer.from(a);
  const bufferB = Buffer.from(b);
  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
};

const requireBasicAuth = (user: string, password: string) => (req: Request, res: Response, next: NextFunction) => {
  const [scheme, encoded] = (req.headers.authorization ?? '').split(' ');
  const [name, pass] = scheme === 'Basic' && encoded
    ? Buffer.from(encoded, 'base64').toString().split(':')
    : [];

  if (name !== undefined && pass !== undefined && safeEqual(name, user) && safeEqual(pass, password)) {
    return next();
  }
  res.setHeader('WWW-Authenticate', 'Basic realm="Colas PMS"');
  return res.status(401).send('Autenticación requerida');
};

export const mountQueueBoard = (app: Express): void => {
  const user = process.env.QUEUE_BOARD_USER;
  const password = process.env.QUEUE_BOARD_PASSWORD;
  if (!user || !password) return;

  const queues = [EMAIL_QUEUE, DEAD_LETTER_QUEUE].map(
    (name) => new BullMQAdapter(new Queue(name, { connection: { ...REDIS_CONNECTION, enableOfflineQueue: false } }))
  );

  const serverAdapter = new ExpressAdapter();
  serverAdapter.setBasePath(BOARD_PATH);
  createBullBoard({ queues, serverAdapter });

  app.use(BOARD_PATH, requireBasicAuth(user, password), serverAdapter.getRouter());
};
