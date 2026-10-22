// src/events/stream_processor.ts
import { EventEmitter } from 'events';
import { Status } from '../domain/task_types';

export interface DomainEvent<T = any> {
  eventId: string;
  eventType: string;
  aggregateId: string;
  timestamp: Date;
  payload: T;
  projectId?: string | null;
  sequence?: number;
}

export interface TaskCreatedPayload {
  title: string;
  projectId: string;
  assignedUserId: string | null;
  status?: string;
  priority?: string;
}

export interface TaskStatusChangedPayload {
  oldStatus: string;
  newStatus: string;
}

export interface TaskAssignedPayload {
  oldUserId: string | null;
  newUserId: string | null;
}

export interface TaskMovedPayload {
  fromProjectId: string;
  toProjectId: string;
}

export const EVENT_TYPES = {
  taskCreated: 'TaskCreated',
  taskAssigned: 'TaskAssigned',
  taskStatusChanged: 'TaskStatusChanged',
  taskCompleted: 'TaskCompleted',
  taskMoved: 'TaskMoved',
  taskUpdated: 'TaskUpdated',
  taskDeleted: 'TaskDeleted'
} as const;

export class EventValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EventValidationError';
  }
}

const isFilled = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

export const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !(value instanceof Date) && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child);
  }
  return value;
};

export class EventStore extends EventEmitter {
  private events: DomainEvent[] = [];
  private ids = new Set<string>();

  public appendEvent(event: DomainEvent): boolean {
    if (!event || !isFilled(event.eventId) || !isFilled(event.eventType) || !isFilled(event.aggregateId)) {
      throw new EventValidationError('El evento requiere eventId, eventType y aggregateId');
    }
    if (!(event.timestamp instanceof Date) || Number.isNaN(event.timestamp.getTime())) {
      throw new EventValidationError('El evento requiere un timestamp válido');
    }
    if (this.ids.has(event.eventId)) return false;

    const stored = deepFreeze<DomainEvent>({
      ...event,
      timestamp: new Date(event.timestamp.getTime()),
      payload: event.payload === undefined ? undefined : structuredClone(event.payload)
    });
    this.events.push(stored);
    this.ids.add(stored.eventId);
    this.publish(stored);
    return true;
  }

  public getEventStream(aggregateId: string): DomainEvent[] {
    return this.events.filter((event) => event.aggregateId === aggregateId);
  }

  public getAllEvents(): DomainEvent[] {
    return [...this.events];
  }

  public get size(): number {
    return this.events.length;
  }

  private publish(event: DomainEvent): void {
    for (const listener of this.listeners('eventPublished')) {
      try {
        const result = listener(event) as unknown;
        if (result && typeof (result as Promise<unknown>).catch === 'function') {
          (result as Promise<unknown>).catch((error: Error) => this.emit('listenerError', error, event));
        }
      } catch (error) {
        this.emit('listenerError', error, event);
      }
    }
  }
}

export interface ProjectMetrics {
  activeTasks: number;
  completedTasks: number;
  totalProcessed: number;
  notStartedTasks: number;
  inProgressTasks: number;
}

interface TrackedTask {
  projectId: string | null;
  status: Status;
}

const asStatus = (value: unknown): Status | null =>
  Object.values(Status).includes(value as Status) ? (value as Status) : null;

export class ProjectAnalyticsProjector {
  private tasks = new Map<string, TrackedTask>();
  private seen = new Set<string>();

  public handleEvent(event: DomainEvent): boolean {
    if (this.seen.has(event.eventId)) return false;
    this.seen.add(event.eventId);

    const payload = event.payload ?? {};
    switch (event.eventType) {
      case EVENT_TYPES.taskCreated:
        this.tasks.set(event.aggregateId, {
          projectId: payload.projectId ?? event.projectId ?? null,
          status: asStatus(payload.status) ?? Status.NotStarted
        });
        break;
      case EVENT_TYPES.taskStatusChanged: {
        const status = asStatus(payload.newStatus);
        if (status) this.upsert(event).status = status;
        break;
      }
      case EVENT_TYPES.taskCompleted:
        this.upsert(event).status = Status.Completed;
        break;
      case EVENT_TYPES.taskMoved:
        this.upsert(event).projectId = payload.toProjectId ?? event.projectId ?? null;
        break;
      case EVENT_TYPES.taskDeleted:
        this.tasks.delete(event.aggregateId);
        break;
      default:
        break;
    }
    return true;
  }

  public getMetrics(projectId?: string): ProjectMetrics {
    let notStarted = 0;
    let inProgress = 0;
    let completed = 0;

    for (const task of this.tasks.values()) {
      if (projectId !== undefined && task.projectId !== projectId) continue;
      if (task.status === Status.Completed) completed++;
      else if (task.status === Status.InProgress) inProgress++;
      else notStarted++;
    }

    const active = notStarted + inProgress;
    return {
      activeTasks: active,
      completedTasks: completed,
      totalProcessed: active + completed,
      notStartedTasks: notStarted,
      inProgressTasks: inProgress
    };
  }

  private upsert(event: DomainEvent): TrackedTask {
    let task = this.tasks.get(event.aggregateId);
    if (!task) {
      task = { projectId: event.projectId ?? null, status: Status.NotStarted };
      this.tasks.set(event.aggregateId, task);
    }
    return task;
  }
}

export const replay = (events: Iterable<DomainEvent>, projector: ProjectAnalyticsProjector): number => {
  let applied = 0;
  for (const event of events) {
    if (projector.handleEvent(event)) applied++;
  }
  return applied;
};

export interface TaskState {
  exists: boolean;
  deleted: boolean;
  title: string | null;
  projectId: string | null;
  status: string | null;
  assignedUserId: string | null;
  version: number;
  lastEventAt: Date | null;
}

export const reconstructTaskState = (events: Iterable<DomainEvent>): TaskState => {
  const state: TaskState = { exists: false, deleted: false, title: null, projectId: null, status: null, assignedUserId: null, version: 0, lastEventAt: null };

  for (const event of events) {
    const payload = event.payload ?? {};
    switch (event.eventType) {
      case EVENT_TYPES.taskCreated:
        state.exists = true;
        state.deleted = false;
        state.title = payload.title ?? null;
        state.projectId = payload.projectId ?? event.projectId ?? null;
        state.status = payload.status ?? Status.NotStarted;
        state.assignedUserId = payload.assignedUserId ?? null;
        break;
      case EVENT_TYPES.taskStatusChanged:
        state.status = payload.newStatus ?? state.status;
        break;
      case EVENT_TYPES.taskCompleted:
        state.status = Status.Completed;
        break;
      case EVENT_TYPES.taskAssigned:
        state.assignedUserId = payload.newUserId ?? null;
        break;
      case EVENT_TYPES.taskMoved:
        state.projectId = payload.toProjectId ?? state.projectId;
        break;
      case EVENT_TYPES.taskUpdated:
        state.title = payload.title ?? state.title;
        break;
      case EVENT_TYPES.taskDeleted:
        state.deleted = true;
        state.exists = false;
        break;
      default:
        continue;
    }
    state.version++;
    state.lastEventAt = event.timestamp;
  }
  return state;
};

export const MAX_WINDOWS = 1000;

export interface WindowCount {
  start: string;
  end: string;
  counts: Record<string, number>;
}

export const countByTumblingWindow = (events: Iterable<DomainEvent>, windowMs: number, eventTypes: string[]): WindowCount[] => {
  if (!Number.isInteger(windowMs) || windowMs <= 0) throw new RangeError('El tamaño de la ventana debe ser un entero positivo de milisegundos');

  const buckets = new Map<number, Record<string, number>>();
  for (const event of events) {
    if (!eventTypes.includes(event.eventType)) continue;
    const start = Math.floor(event.timestamp.getTime() / windowMs) * windowMs;
    const counts = buckets.get(start) ?? Object.fromEntries(eventTypes.map((type) => [type, 0]));
    counts[event.eventType]++;
    buckets.set(start, counts);
  }
  if (buckets.size === 0) return [];

  const starts = [...buckets.keys()];
  const first = Math.min(...starts);
  const last = Math.max(...starts);
  if ((last - first) / windowMs + 1 > MAX_WINDOWS) throw new RangeError(`El rango abarca más de ${MAX_WINDOWS} ventanas; use una ventana mayor`);

  const result: WindowCount[] = [];
  for (let start = first; start <= last; start += windowMs) {
    result.push({
      start: new Date(start).toISOString(),
      end: new Date(start + windowMs).toISOString(),
      counts: buckets.get(start) ?? Object.fromEntries(eventTypes.map((type) => [type, 0]))
    });
  }
  return result;
};
