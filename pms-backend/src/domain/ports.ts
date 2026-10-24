// src/domain/ports.ts
import { Task } from './task';

export interface ITaskReader {
  findById(id: string): Promise<Task | null>;
  findByProjectId(projectId: string): Promise<Task[]>;
}

export interface ITaskWriter {
  save(task: Task): Promise<Task>;
}

export interface ITaskRepository extends ITaskReader, ITaskWriter {}

export interface IProjectReader {
  exists(projectId: string): Promise<boolean>;
}

export interface IUserReader {
  exists(userId: string): Promise<boolean>;
}

export interface ITaskEvents {
  taskCreated(task: Task, actorId: string): Promise<void>;
}
