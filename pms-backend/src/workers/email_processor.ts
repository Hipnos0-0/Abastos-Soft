// src/workers/email_processor.ts
import { UnrecoverableError } from 'bullmq';
import { Middleware, Pipeline } from '../utils/pipeline';
import { sendMail } from '../utils/email_util';

export interface EmailJob {
  id?: string;
  data: unknown;
}

export interface EmailContext {
  jobId?: string;
  data: unknown;
  email?: { to: string; subject: string; html: string };
}

export interface EmailProcessorDeps {
  send: (to: string, subject: string, html: string) => Promise<boolean>;
  logger: Pick<Console, 'log'>;
  now: () => number;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_SUBJECT_LENGTH = 200;

const defaultDeps: EmailProcessorDeps = { send: sendMail, logger: console, now: () => Date.now() };

export const timing = (deps: EmailProcessorDeps): Middleware<EmailContext> => async (ctx, next) => {
  const started = deps.now();
  await next();
  deps.logger.log(`[OK] Correo enviado a ${ctx.email?.to} (job ${ctx.jobId}) en ${deps.now() - started} ms`);
};

export const validatePayload: Middleware<EmailContext> = async (ctx, next) => {
  const data = ctx.data as Record<string, unknown> | null;
  const problems: string[] = [];

  if (typeof data !== 'object' || data === null) {
    problems.push('el trabajo no tiene datos');
  } else {
    if (typeof data.to !== 'string' || !EMAIL_PATTERN.test(data.to)) problems.push('destinatario inválido');
    if (typeof data.subject !== 'string' || data.subject.trim() === '' || data.subject.length > MAX_SUBJECT_LENGTH) problems.push('asunto inválido');
    if (typeof data.html !== 'string' || data.html === '') problems.push('cuerpo vacío');
  }
  if (problems.length > 0) {
    throw new UnrecoverableError(`Datos de correo inválidos: ${problems.join(', ')}`);
  }

  const { to, subject, html } = data as { to: string; subject: string; html: string };
  ctx.email = { to, subject, html };
  await next();
};

export const sendEmail = (deps: EmailProcessorDeps): Middleware<EmailContext> => async (ctx) => {
  const { to, subject, html } = ctx.email as { to: string; subject: string; html: string };
  if (!(await deps.send(to, subject, html))) {
    throw new Error(`Fallo al enviar correo a ${to}`);
  }
};

export const buildEmailPipeline = (deps: EmailProcessorDeps = defaultDeps): Pipeline<EmailContext> =>
  new Pipeline<EmailContext>().use(timing(deps)).use(validatePayload).use(sendEmail(deps));

export const processEmailJob = (job: EmailJob, deps: EmailProcessorDeps = defaultDeps): Promise<void> =>
  buildEmailPipeline(deps).execute({ jobId: job.id, data: job.data });
