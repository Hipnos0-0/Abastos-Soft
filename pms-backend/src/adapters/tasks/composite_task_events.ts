// src/adapters/tasks/composite_task_events.ts
import { ITaskEvents } from '../../domain/ports';
import { Task } from '../../domain/task';

export class CompositeTaskEvents implements ITaskEvents {
  constructor(private readonly listeners: ITaskEvents[]) {}

  public async taskCreated(task: Task, actorId: string): Promise<void> {
    const results = await Promise.allSettled(this.listeners.map((listener) => listener.taskCreated(task, actorId)));
    for (const result of results) {
      if (result.status === 'rejected') console.error(`[ERROR] Un oyente del evento de tarea falló: ${result.reason?.message ?? result.reason}`);
    }
  }
}
