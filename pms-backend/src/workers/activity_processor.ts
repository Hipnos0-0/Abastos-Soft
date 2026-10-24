// src/workers/activity_processor.ts
import { UnrecoverableError } from 'bullmq';
import { ActivityEvent, ActivityLoggerService } from '../engines/activity_logger_service';
import { HistoryJob, LogEventJob } from '../utils/activity_log';

interface JobLike {
  id?: string;
  name: string;
  data: unknown;
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

const parseLogEvent = (data: any): LogEventJob => {
  if (!data || !isText(data.taskId) || !isText(data.userId) || !isText(data.action)) {
    throw new UnrecoverableError('Evento de actividad inválido: se requieren taskId, userId y action');
  }
  if (data.taskId.includes(':')) throw new UnrecoverableError('Evento de actividad inválido: taskId no puede contener ":"');
  return { taskId: data.taskId, userId: data.userId, action: data.action, details: data.details };
};

export const processActivityJob = async (job: JobLike, service: ActivityLoggerService): Promise<ActivityEvent[] | void> => {
  if (job.name === 'logEvent') {
    const event = parseLogEvent(job.data);
    await service.logEvent(event.taskId, event.userId, event.action, event.details);
    return;
  }

  if (job.name === 'taskHistory') {
    const { taskId, limit } = job.data as HistoryJob;
    return service.getTaskHistory(taskId, { limit, newestFirst: true });
  }

  throw new UnrecoverableError(`Tipo de trabajo de actividad desconocido: ${job.name}`);
};
