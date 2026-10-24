// src/notifications/recipient_strategies.ts
import { DatabaseUtil } from '../utils/db';
import { ProjectsUtil } from '../utils/projects_util';
import { isUuid } from '../utils/validator';
import { Tasks } from '../components/tasks/tasks_entity';
import { Users } from '../components/users/users_entity';

export type TaskRef = Pick<Tasks, 'name' | 'project_id' | 'user_id'>;

export interface RecipientStrategy {
  resolve(task: TaskRef, actorId: string): Promise<string[]>;
}

export class ProjectMembersStrategy implements RecipientStrategy {
  public async resolve(task: TaskRef, actorId: string): Promise<string[]> {
    const members = await ProjectsUtil.getProjectMembers(task.project_id, actorId);
    return members.map((member) => member.email);
  }
}

export class AssigneeStrategy implements RecipientStrategy {
  public async resolve(task: TaskRef, actorId: string): Promise<string[]> {
    if (!task.user_id || task.user_id === actorId || !isUuid(task.user_id)) return [];

    const assignee = await new DatabaseUtil().getRepository(Users).findOne({
      where: { user_id: task.user_id },
      select: { email: true }
    });
    return assignee ? [assignee.email] : [];
  }
}
