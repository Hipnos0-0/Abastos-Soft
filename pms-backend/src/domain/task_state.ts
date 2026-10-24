// src/domain/task_state.ts
import { Status } from './task_types';

export interface TaskDates {
  actual_start_time: Date | null;
  actual_end_time: Date | null;
}

export interface TransitionResult {
  status: Status;
  dates: TaskDates;
  changed: boolean;
}

export class InvalidTransitionError extends Error {
  constructor(public readonly from: Status, public readonly to: Status, public readonly allowed: Status[]) {
    super(`Transición no permitida: ${from} → ${to}. Desde ${from} solo se puede pasar a: ${allowed.length ? allowed.join(', ') : 'ningún estado'}`);
    this.name = 'InvalidTransitionError';
  }
}

abstract class TaskState {
  public abstract readonly status: Status;
  protected abstract readonly allowed: readonly Status[];

  public allowedTargets(): Status[] {
    return [...this.allowed];
  }

  public canTransitionTo(target: Status): boolean {
    return this.allowed.includes(target);
  }

  public abstract enter(dates: TaskDates, now: Date): TaskDates;
}

class NotStartedState extends TaskState {
  public readonly status = Status.NotStarted;
  protected readonly allowed = [Status.InProgress] as const;

  public enter(): TaskDates {
    return { actual_start_time: null, actual_end_time: null };
  }
}

class InProgressState extends TaskState {
  public readonly status = Status.InProgress;
  protected readonly allowed = [Status.NotStarted, Status.Completed] as const;

  public enter(dates: TaskDates, now: Date): TaskDates {
    return { actual_start_time: dates.actual_start_time ?? now, actual_end_time: null };
  }
}

class CompletedState extends TaskState {
  public readonly status = Status.Completed;
  protected readonly allowed = [Status.InProgress] as const;

  public enter(dates: TaskDates, now: Date): TaskDates {
    return { actual_start_time: dates.actual_start_time ?? now, actual_end_time: now };
  }
}

const STATES: Record<Status, TaskState> = {
  [Status.NotStarted]: new NotStartedState(),
  [Status.InProgress]: new InProgressState(),
  [Status.Completed]: new CompletedState()
};

export class TaskStateMachine {
  public static initialStatus(): Status {
    return Status.NotStarted;
  }

  public static allowedTransitions(from: Status): Status[] {
    return STATES[from].allowedTargets();
  }

  public static canTransition(from: Status, to: Status): boolean {
    return from === to || STATES[from].canTransitionTo(to);
  }

  public static assertTransition(from: Status, to: Status): void {
    if (!TaskStateMachine.canTransition(from, to)) {
      throw new InvalidTransitionError(from, to, STATES[from].allowedTargets());
    }
  }

  public static transition(from: Status, to: Status, dates: TaskDates, now: Date = new Date()): TransitionResult {
    if (from === to) return { status: to, dates, changed: false };

    TaskStateMachine.assertTransition(from, to);
    return { status: to, dates: STATES[to].enter(dates, now), changed: true };
  }
}
