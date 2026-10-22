// src/utils/projects_util.ts
import { In } from 'typeorm';
import { DatabaseUtil } from './db';
import { isUuid } from './validator';
import { Projects } from '../components/projects/projects_entity';
import { Users } from '../components/users/users_entity';

export class ProjectsUtil {
  public static async getProjectMembers(projectId: string, excludeUserId?: string): Promise<Users[]> {
    const db = new DatabaseUtil();
    const project = await db.getRepository(Projects).findOneBy({ project_id: projectId });
    if (!project) return [];

    const memberIds = (project.user_ids ?? []).filter((id) => isUuid(id) && id !== excludeUserId);
    if (memberIds.length === 0) return [];

    return db.getRepository(Users).find({
      where: { user_id: In(memberIds) },
      select: { user_id: true, email: true }
    });
  }
}
