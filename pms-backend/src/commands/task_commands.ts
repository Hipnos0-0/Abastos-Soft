// src/commands/task_commands.ts
import { EntityManager } from 'typeorm';
import { DatabaseUtil } from '../utils/db';
import { InvalidTransitionError, TaskStateMachine } from '../domain/task_state';
import { Status, Tasks } from '../components/tasks/tasks_entity';
import { HistoryAction, TaskHistory } from '../components/tasks/task_history_entity';
import { ConflictError } from '../domain/errors';
import { assertActiveCapacity } from './active_limit';
import { RetryOptions, isRetryableTransactionError, runSerializable } from '../utils/serializable_transaction';

export class CommandError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'CommandError';
  }
}

export interface CommandOutcome<R> {
  action: HistoryAction;
  previous: Record<string, unknown>;
  current: Record<string, unknown>;
  result: R;
}

export const COMMAND_RETRY: RetryOptions = { maxRetries: 5, initialDelayMs: 50 };

const guardCapacity = async (manager: EntityManager, projectId: string): Promise<void> => {
  try {
    await assertActiveCapacity(manager, projectId);
  } catch (error) {
    if (error instanceof ConflictError) throw new CommandError(409, error.message);
    throw error;
  }
};

const concurrencyConflict = () => new CommandError(409, 'La operación entró en conflicto con otra simultánea; intente de nuevo');

export interface Command<R> {
  readonly serializable?: boolean;
  execute(manager: EntityManager): Promise<CommandOutcome<R> | null>;
}

export const lockTask = async (manager: EntityManager, taskId: string): Promise<Tasks> => {
  const task = await manager.findOne(Tasks, { where: { task_id: taskId }, lock: { mode: 'pessimistic_write' } });
  if (!task) throw new CommandError(404, 'Tarea no encontrada');
  return task;
};

const iso = (date: Date | null): string | null => (date ? new Date(date).toISOString() : null);
const parseDate = (value: unknown): Date | null => (typeof value === 'string' ? new Date(value) : null);

const statusSnapshot = (task: Tasks) => ({
  status: task.status,
  actual_start_time: iso(task.actual_start_time),
  actual_end_time: iso(task.actual_end_time)
});

export class ChangeStatusCommand implements Command<Tasks> {
  public readonly serializable: boolean;

  constructor(private readonly taskId: string, private readonly target: Status, private readonly now: Date = new Date()) {
    this.serializable = target === Status.InProgress;
  }

  public async execute(manager: EntityManager): Promise<CommandOutcome<Tasks> | null> {
    const task = await lockTask(manager, this.taskId);
    if (task.status === this.target) return null;
    if (this.target === Status.InProgress) await guardCapacity(manager, task.project_id);

    let transition;
    try {
      transition = TaskStateMachine.transition(
        task.status,
        this.target,
        { actual_start_time: task.actual_start_time, actual_end_time: task.actual_end_time },
        this.now
      );
    } catch (error) {
      if (error instanceof InvalidTransitionError) throw new CommandError(409, error.message);
      throw error;
    }

    await manager.update(Tasks, { task_id: this.taskId }, {
      status: transition.status,
      actual_start_time: transition.dates.actual_start_time,
      actual_end_time: transition.dates.actual_end_time
    });
    const updated = await manager.findOneByOrFail(Tasks, { task_id: this.taskId });
    return { action: 'status', previous: statusSnapshot(task), current: statusSnapshot(updated), result: updated };
  }
}

export class AssignUserCommand implements Command<Tasks> {
  constructor(private readonly taskId: string, private readonly userId: string | null) {}

  public async execute(manager: EntityManager): Promise<CommandOutcome<Tasks> | null> {
    const task = await lockTask(manager, this.taskId);
    if ((task.user_id ?? null) === this.userId) return null;

    await manager.update(Tasks, { task_id: this.taskId }, { user_id: this.userId });
    const updated = await manager.findOneByOrFail(Tasks, { task_id: this.taskId });
    return { action: 'assign', previous: { user_id: task.user_id ?? null }, current: { user_id: this.userId }, result: updated };
  }
}

type Undo = (manager: EntityManager, task: Tasks, record: TaskHistory) => Promise<void>;

const changedAfter = () => new CommandError(409, 'La tarea cambió después de ese cambio; no se puede deshacer');

const UNDO: Record<HistoryAction, Undo> = {
  status: async (manager, task, record) => {
    if (task.status !== record.current.status) throw changedAfter();
    if (record.previous.status === Status.InProgress) await guardCapacity(manager, task.project_id);
    await manager.update(Tasks, { task_id: task.task_id }, {
      status: record.previous.status as Status,
      actual_start_time: parseDate(record.previous.actual_start_time),
      actual_end_time: parseDate(record.previous.actual_end_time)
    });
  },
  assign: async (manager, task, record) => {
    if ((task.user_id ?? null) !== (record.current.user_id ?? null)) throw changedAfter();
    await manager.update(Tasks, { task_id: task.task_id }, { user_id: (record.previous.user_id as string | null) ?? null });
  }
};

export class CommandManager {
  constructor(private readonly db: DatabaseUtil = new DatabaseUtil(), private readonly retry: RetryOptions = COMMAND_RETRY) {}

  public run<R>(taskId: string, actorId: string | null, command: Command<R>): Promise<{ changed: boolean; result?: R }> {
    const work = async (manager: EntityManager) => {
      const outcome = await command.execute(manager);
      if (!outcome) return { changed: false };

      await manager.save(manager.create(TaskHistory, {
        task_id: taskId,
        actor_id: actorId,
        action: outcome.action,
        previous: outcome.previous,
        current: outcome.current
      }));
      return { changed: true, result: outcome.result };
    };

    return command.serializable ? this.serializable(work) : this.db.getDataSource().transaction(work);
  }

  public undoLast(taskId: string): Promise<TaskHistory> {
    return this.serializable(async (manager) => {
      const task = await lockTask(manager, taskId);
      const last = await manager.findOne(TaskHistory, {
        where: { task_id: taskId, undone: false },
        order: { created_at: 'DESC' }
      });
      if (!last) throw new CommandError(404, 'No hay cambios para deshacer');

      await UNDO[last.action](manager, task, last);
      await manager.update(TaskHistory, { history_id: last.history_id }, { undone: true });
      return { ...last, undone: true };
    });
  }

  private async serializable<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await runSerializable(this.db.getDataSource(), work, this.retry);
    } catch (error) {
      if (isRetryableTransactionError(error)) throw concurrencyConflict();
      throw error;
    }
  }

  public async history(taskId: string, page: number, limit: number): Promise<{ items: TaskHistory[]; total: number }> {
    const [items, total] = await this.db.getRepository(TaskHistory).findAndCount({
      where: { task_id: taskId },
      order: { created_at: 'DESC' },
      skip: (page - 1) * limit,
      take: limit
    });
    return { items, total };
  }
}
