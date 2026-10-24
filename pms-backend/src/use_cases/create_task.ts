// src/use_cases/create_task.ts
import { NewTaskInput, Task } from '../domain/task';
import { ITaskEvents, ITaskWriter, IProjectReader, IUserReader } from '../domain/ports';
import { NotFoundError } from '../domain/errors';

export interface CreateTaskInput extends NewTaskInput {
  actorId: string;
}

export class CreateTaskUseCase {
  constructor(
    private readonly tasks: ITaskWriter,
    private readonly projects: IProjectReader,
    private readonly users: IUserReader,
    private readonly events: ITaskEvents
  ) {}

  public async execute(input: CreateTaskInput): Promise<Task> {
    const draft = Task.create(input);

    if (!(await this.projects.exists(draft.projectId))) throw new NotFoundError('Proyecto no encontrado');
    if (draft.assignedUserId && !(await this.users.exists(draft.assignedUserId))) {
      throw new NotFoundError('Usuario asignado no encontrado');
    }

    const saved = await this.tasks.save(draft);
    await this.events.taskCreated(saved, input.actorId);
    return saved;
  }
}
