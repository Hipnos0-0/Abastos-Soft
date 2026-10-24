// tests/hooks.ts
import { promises as fs } from 'fs';
import { Queue } from 'bullmq';
import { DatabaseUtil } from '../src/utils/db';
import { EMAIL_QUEUE, REDIS_CONNECTION } from '../src/utils/notification_util';
import { Roles } from '../src/components/roles/roles_entity';
import { Users } from '../src/components/users/users_entity';
import { RolesUtil } from '../src/components/roles/roles_controller';
import { encryptString } from '../src/utils/common';
import { TEST_ADMIN, testState } from './helpers/state';

const truncateAll = async (db: DatabaseUtil): Promise<void> => {
  await db.getDataSource().query('TRUNCATE domain_events, comments, tasks, projects, users, roles RESTART IDENTITY CASCADE');
};

export const mochaHooks = {
  async beforeAll(this: Mocha.Context): Promise<void> {
    this.timeout(60000);
    const db = new DatabaseUtil();
    await db.waitForConnection();
    await truncateAll(db);

    const role = await db.getRepository(Roles).save({
      name: 'TestAdmin',
      description: 'Rol de pruebas con todos los permisos',
      rights: RolesUtil.getAllPermissionsFromRights().join(',')
    });
    const user = await db.getRepository(Users).save({
      fullname: 'Administrador de Pruebas',
      username: TEST_ADMIN.username,
      email: TEST_ADMIN.email,
      password: await encryptString(TEST_ADMIN.password),
      role_ids: [role.role_id]
    });

    testState.adminRoleId = role.role_id;
    testState.adminUserId = user.user_id;
  },

  async afterAll(): Promise<void> {
    const db = new DatabaseUtil();
    await truncateAll(db);
    await db.getDataSource().destroy();

    const testQueue = new Queue(EMAIL_QUEUE, {
      connection: { ...REDIS_CONNECTION, enableOfflineQueue: false },
      prefix: process.env.QUEUE_PREFIX
    });
    testQueue.on('error', () => undefined);
    await fs.rm(process.env.LOCAL_UPLOAD_DIR as string, { recursive: true, force: true });
    await testQueue.obliterate({ force: true }).catch(() => undefined);
    await testQueue.close().catch(() => undefined);
  }
};
