// tests/helpers/in_memory_task_repository.ts
import { randomUUID } from 'crypto';
import { ITaskRepository } from '../../src/domain/ports';
import { Task, TaskProps } from '../../src/domain/task';
import { ConflictError } from '../../src/domain/errors';

export class InMemoryTaskRepository implements ITaskRepository {
  private readonly items = new Map<string, TaskProps>();
  private tick = 0;

  public async save(task: Task): Promise<Task> {
    const data = task.snapshot();
    const id = data.id ?? randomUUID();
    for (const [otherId, other] of this.items) {
      if (otherId !== id && other.name === data.name) throw new ConflictError('Ya existe una tarea con ese nombre');
    }
    const previous = this.items.get(id);
    const now = new Date(Date.now() + this.tick++);
    const stored: TaskProps = { ...data, id, createdAt: previous?.createdAt ?? now, updatedAt: now };
    this.items.set(id, stored);
    return Task.restore(stored);
  }

  public async findById(id: string): Promise<Task | null> {
    const found = this.items.get(id);
    return found ? Task.restore(found) : null;
  }

  public async findByProjectId(projectId: string): Promise<Task[]> {
    return [...this.items.values()]
      .filter((item) => item.projectId === projectId)
      .sort((a, b) => (a.createdAt as Date).getTime() - (b.createdAt as Date).getTime())
      .map((item) => Task.restore(item));
  }

  public get size(): number {
    return this.items.size;
  }
}
