// src/utils/task_notifications.ts
import { escapeHtml } from './notification_util';
import { notifyAll } from '../notifications/notifier';
import { AssigneeStrategy, ProjectMembersStrategy, RecipientStrategy, TaskRef } from '../notifications/recipient_strategies';
import { Tasks, Status } from '../components/tasks/tasks_entity';

const STATUS_LABELS: Record<Status, string> = {
  [Status.NotStarted]: 'No iniciada',
  [Status.InProgress]: 'En progreso',
  [Status.Completed]: 'Completada'
};

const toMembers: RecipientStrategy = new ProjectMembersStrategy();
const toAssignee: RecipientStrategy = new AssigneeStrategy();

const safely = async (label: string, action: () => Promise<void>): Promise<void> => {
  try {
    await action();
  } catch (error: any) {
    console.error(`[ERROR] No se pudo encolar la notificación (${label}): ${error.message}`);
  }
};

const dispatch = async (strategy: RecipientStrategy, task: TaskRef, actorId: string, subject: string, html: string): Promise<void> => {
  await notifyAll({ recipients: await strategy.resolve(task, actorId), subject, html });
};

export class TaskNotifications {
  public static created(task: TaskRef, actorId: string): Promise<void> {
    return safely('creación', () => dispatch(
      toMembers,
      task,
      actorId,
      `Nueva tarea creada: ${task.name}`,
      `<p>Se ha creado la tarea <b>${escapeHtml(task.name)}</b> en un proyecto en el que participas.</p>`
    ));
  }

  public static statusChanged(task: Tasks, previousStatus: Status, actorId: string): Promise<void> {
    return safely('estado', () => dispatch(
      toMembers,
      task,
      actorId,
      `Estado actualizado: ${task.name}`,
      `<p>La tarea <b>${escapeHtml(task.name)}</b> cambió de <b>${STATUS_LABELS[previousStatus]}</b> a <b>${STATUS_LABELS[task.status]}</b>.</p>`
    ));
  }

  public static assigned(task: Tasks, actorId: string): Promise<void> {
    return safely('asignación', () => dispatch(
      toAssignee,
      task,
      actorId,
      `Te asignaron la tarea: ${task.name}`,
      `<p>Ahora eres responsable de la tarea <b>${escapeHtml(task.name)}</b>.</p>`
    ));
  }

  public static commented(task: Tasks, commentText: string, actorId: string): Promise<void> {
    return safely('comentario', () => dispatch(
      toMembers,
      task,
      actorId,
      `Nuevo comentario en: ${task.name}`,
      `<p>Se agregó un comentario a la tarea <b>${escapeHtml(task.name)}</b>:</p><blockquote>${escapeHtml(commentText)}</blockquote>`
    ));
  }

  public static attachmentAdded(task: Tasks, fileName: string, actorId: string): Promise<void> {
    return safely('archivo adjunto', () => dispatch(
      toMembers,
      task,
      actorId,
      `Nuevo archivo en: ${task.name}`,
      `<p>Se adjuntó el archivo <b>${escapeHtml(fileName)}</b> a la tarea <b>${escapeHtml(task.name)}</b>.</p>`
    ));
  }
}
