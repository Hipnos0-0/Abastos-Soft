// src/components/tasks/tasks_presenter.ts
import { IApiResponse } from '../../utils/base_service';
import { Tasks } from './tasks_entity';
import { TaskHistory } from './task_history_entity';
import { parseAttachments, toPublic } from './attachments';

export const presentTask = (task: any) => {
  const { supported_files, ...rest } = task;
  return { ...rest, attachments: parseAttachments(supported_files).map(toPublic) };
};

export const presentResult = (result: IApiResponse<Tasks>): IApiResponse<Tasks> => {
  if (result.statusCode >= 400 || !result.data) return result;
  const data = Array.isArray(result.data) ? result.data.map(presentTask) : presentTask(result.data);
  return { ...result, data } as IApiResponse<Tasks>;
};

export const presentHistory = (entry: TaskHistory) => ({
  id: entry.history_id,
  action: entry.action,
  actorId: entry.actor_id,
  previous: entry.previous,
  current: entry.current,
  undone: entry.undone,
  createdAt: entry.created_at
});
