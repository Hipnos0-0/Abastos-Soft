// src/domain/task.ts
import { Priority, Status } from './task_types';
import { TaskStateMachine } from './task_state';
import { ValidationError } from './errors';

export const TASK_NAME_MIN = 3;
export const TASK_NAME_MAX = 30;
export const TASK_DESCRIPTION_MAX = 500;

export interface NewTaskInput {
  name: string;
  projectId: string;
  description?: string | null;
  assignedUserId?: string | null;
  estimatedStart?: Date | null;
  estimatedEnd?: Date | null;
  priority?: Priority;
  status?: Status;
}

export interface TaskProps {
  id: string | null;
  name: string;
  description: string | null;
  projectId: string;
  assignedUserId: string | null;
  estimatedStart: Date | null;
  estimatedEnd: Date | null;
  actualStart: Date | null;
  actualEnd: Date | null;
  priority: Priority;
  status: Status;
  createdAt: Date | null;
  updatedAt: Date | null;
}

const invalidDate = (value: Date | null | undefined): boolean => !!value && Number.isNaN(value.getTime());

export class Task {
  private constructor(private readonly props: TaskProps) {}

  public static create(input: NewTaskInput): Task {
    const name = (input.name ?? '').trim();
    const description = input.description ?? null;
    const estimatedStart = input.estimatedStart ?? null;
    const estimatedEnd = input.estimatedEnd ?? null;
    const priority = input.priority ?? Priority.Medium;
    const problems: string[] = [];

    if (name.length < TASK_NAME_MIN || name.length > TASK_NAME_MAX) {
      problems.push(`El nombre debe contener entre ${TASK_NAME_MIN} y ${TASK_NAME_MAX} caracteres`);
    }
    if (!input.projectId) problems.push('La tarea debe estar asociada a un proyecto');
    if (description !== null && description.length > TASK_DESCRIPTION_MAX) {
      problems.push(`La descripción supera el límite de ${TASK_DESCRIPTION_MAX} caracteres`);
    }
    if (invalidDate(estimatedStart)) problems.push('La fecha estimada de inicio no es válida');
    if (invalidDate(estimatedEnd)) problems.push('La fecha estimada de fin no es válida');
    if (estimatedStart && estimatedEnd && !invalidDate(estimatedStart) && !invalidDate(estimatedEnd) && estimatedEnd <= estimatedStart) {
      problems.push('La fecha estimada de fin debe ser posterior a la de inicio');
    }
    if (!Object.values(Priority).includes(priority)) problems.push('Prioridad no válida');
    if (input.status !== undefined && input.status !== TaskStateMachine.initialStatus()) {
      problems.push(`Una tarea nueva debe iniciar en ${TaskStateMachine.initialStatus()}`);
    }
    if (problems.length > 0) throw new ValidationError(problems);

    return new Task({
      id: null,
      name,
      description,
      projectId: input.projectId,
      assignedUserId: input.assignedUserId ?? null,
      estimatedStart,
      estimatedEnd,
      actualStart: null,
      actualEnd: null,
      priority,
      status: TaskStateMachine.initialStatus(),
      createdAt: null,
      updatedAt: null
    });
  }

  public static restore(props: TaskProps): Task {
    return new Task({ ...props });
  }

  public get id(): string | null { return this.props.id; }
  public get name(): string { return this.props.name; }
  public get description(): string | null { return this.props.description; }
  public get projectId(): string { return this.props.projectId; }
  public get assignedUserId(): string | null { return this.props.assignedUserId; }
  public get estimatedStart(): Date | null { return this.props.estimatedStart; }
  public get estimatedEnd(): Date | null { return this.props.estimatedEnd; }
  public get actualStart(): Date | null { return this.props.actualStart; }
  public get actualEnd(): Date | null { return this.props.actualEnd; }
  public get priority(): Priority { return this.props.priority; }
  public get status(): Status { return this.props.status; }
  public get createdAt(): Date | null { return this.props.createdAt; }
  public get updatedAt(): Date | null { return this.props.updatedAt; }

  public snapshot(): TaskProps {
    return { ...this.props };
  }
}
