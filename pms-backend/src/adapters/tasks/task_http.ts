// src/adapters/tasks/task_http.ts
import { Response } from 'express';
import { Task } from '../../domain/task';
import { ConflictError, DomainError, NotFoundError, ValidationError } from '../../domain/errors';
import { CreateTaskInput } from '../../use_cases/create_task';

const toDate = (value: unknown): Date | null => (value === undefined || value === null || value === '' ? null : new Date(String(value)));

export const toCreateTaskInput = (body: Record<string, any>, actorId: string): CreateTaskInput => ({
  name: typeof body.name === 'string' ? body.name : '',
  projectId: typeof body.project_id === 'string' ? body.project_id : '',
  description: body.description ?? null,
  assignedUserId: body.user_id ?? null,
  estimatedStart: toDate(body.estimated_start_time),
  estimatedEnd: toDate(body.estimated_end_time),
  priority: body.priority,
  status: body.status,
  actorId
});

export const presentDomainTask = (task: Task) => ({
  task_id: task.id,
  name: task.name,
  description: task.description,
  project_id: task.projectId,
  user_id: task.assignedUserId,
  estimated_start_time: task.estimatedStart,
  estimated_end_time: task.estimatedEnd,
  actual_start_time: task.actualStart,
  actual_end_time: task.actualEnd,
  priority: task.priority,
  status: task.status,
  created_at: task.createdAt,
  updated_at: task.updatedAt,
  attachments: []
});

const statusOf = (error: DomainError): number => {
  if (error instanceof ValidationError) return 400;
  if (error instanceof NotFoundError) return 404;
  if (error instanceof ConflictError) return 409;
  return 500;
};

export const respondDomainError = (res: Response, error: unknown): boolean => {
  if (!(error instanceof DomainError)) return false;
  const statusCode = statusOf(error);
  res.status(statusCode).json({ statusCode, status: 'error', message: error.message });
  return true;
};
