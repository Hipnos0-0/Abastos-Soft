// src/adapters/tasks/typeorm_lookups.ts
import { Repository } from 'typeorm';
import { IProjectReader, IUserReader } from '../../domain/ports';
import { Projects } from '../../components/projects/projects_entity';
import { Users } from '../../components/users/users_entity';
import { isUuid } from '../../utils/validator';

export class TypeOrmProjectReader implements IProjectReader {
  constructor(private readonly repository: Repository<Projects>) {}

  public async exists(projectId: string): Promise<boolean> {
    return isUuid(projectId) && (await this.repository.exists({ where: { project_id: projectId } }));
  }
}

export class TypeOrmUserReader implements IUserReader {
  constructor(private readonly repository: Repository<Users>) {}

  public async exists(userId: string): Promise<boolean> {
    return isUuid(userId) && (await this.repository.exists({ where: { user_id: userId } }));
  }
}
