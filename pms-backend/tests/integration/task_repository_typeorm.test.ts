// tests/integration/task_repository_typeorm.test.ts
import request from 'supertest';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { DatabaseUtil } from '../../src/utils/db';
import { Tasks } from '../../src/components/tasks/tasks_entity';
import { TypeOrmTaskRepository } from '../../src/adapters/tasks/typeorm_task_repository';
import { taskRepositoryContract } from '../contract/task_repository_contract';

describe('Pruebas de integración: repositorio de tareas con TypeORM', () => {
  let token: string;
  let projectIds: string[] = [];
  let user: { roleId: string; userId: string; email: string; token: string } | undefined;

  taskRepositoryContract('TypeORM', async () => {
    token = await adminToken();
    user = await createRoleAndUser(token, 'contratorepo', 'get_details_task');
    const auth = { Authorization: `Bearer ${token}` };
    projectIds = [
      (await request(app).post('/api/projects').set(auth).send({ name: 'Contrato Repo A' })).body.data.project_id,
      (await request(app).post('/api/projects').set(auth).send({ name: 'Contrato Repo B' })).body.data.project_id
    ];
    return {
      repository: new TypeOrmTaskRepository(new DatabaseUtil().getRepository(Tasks)),
      projectId: projectIds[0],
      otherProjectId: projectIds[1],
      userId: user.userId
    };
  });

  after(async () => {
    const auth = { Authorization: `Bearer ${token}` };
    for (const id of projectIds) await request(app).delete(`/api/projects/${id}`).set(auth);
    if (user) {
      await request(app).delete(`/api/users/${user.userId}`).set(auth);
      await request(app).delete(`/api/roles/${user.roleId}`).set(auth);
    }
  });
});
