// tests/integration/transactions.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { testState } from '../helpers/state';
import { NotificationUtil } from '../../src/utils/notification_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Status, Tasks } from '../../src/components/tasks/tasks_entity';
import { TaskTransactionService } from '../../src/components/tasks/task_transaction_service';
import { ChangeStatusCommand, CommandError, CommandManager } from '../../src/commands/task_commands';
import { executeSerializableTransaction, isRetryableTransactionError } from '../../src/utils/serializable_transaction';

describe('Pruebas de integración: aislamiento, anomalías y límite de tareas activas', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  const projectIds: string[] = [];
  let counter = 0;

  const db = () => new DatabaseUtil();
  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const newProject = async (): Promise<string> => {
    const id = (await request(app).post('/api/projects').set(auth()).send({ name: `Proyecto Tx ${++counter}`, user_ids: [member.userId] })).body.data.project_id;
    projectIds.push(id);
    return id;
  };
  const newTask = async (projectId: string): Promise<string> =>
    (await request(app).post('/api/tasks').set(auth()).send({ name: `Tarea Tx ${++counter}`, project_id: projectId })).body.data.task_id;
  const activeCount = (projectId: string) => db().getRepository(Tasks).countBy({ project_id: projectId, status: Status.InProgress });
  const withLimit = async (limit: number, work: () => Promise<void>) => {
    const previous = process.env.MAX_ACTIVE_TASKS_PER_PROJECT;
    process.env.MAX_ACTIVE_TASKS_PER_PROJECT = String(limit);
    try {
      await work();
    } finally {
      process.env.MAX_ACTIVE_TASKS_PER_PROJECT = previous;
    }
  };
  const nameCache = new Map<string, string>();
  const nameOf = async (taskId: string): Promise<string> => {
    if (!nameCache.has(taskId)) nameCache.set(taskId, (await request(app).get(`/api/tasks/${taskId}`).set(auth())).body.data.name);
    return nameCache.get(taskId) as string;
  };
  const start = async (taskId: string, projectId: string, as = token) =>
    request(app).put(`/api/tasks/${taskId}`).set(auth(as)).send({ name: await nameOf(taskId), project_id: projectId, status: 'In-Progress' });

  before(async () => {
    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembrotx', 'get_details_task');
  });

  after(async () => {
    sinon.restore();
    for (const id of projectIds) await request(app).delete(`/api/projects/${id}`).set(auth());
    await request(app).delete(`/api/users/${member.userId}`).set(auth());
    await request(app).delete(`/api/roles/${member.roleId}`).set(auth());
  });

  describe('anomalía de sesgo de escritura (Write Skew) en PostgreSQL', () => {
    const table = 'ch15_oncall';

    const prepare = async () => {
      await db().getDataSource().query(`DROP TABLE IF EXISTS ${table}`);
      await db().getDataSource().query(`CREATE TABLE ${table} (doctor text PRIMARY KEY, on_call boolean NOT NULL)`);
      await db().getDataSource().query(`INSERT INTO ${table} VALUES ('alice', true), ('bob', true)`);
    };

    const goOffDuty = async (doctor: string, level: 'READ COMMITTED' | 'SERIALIZABLE', gate: Promise<void>, arrived: () => void) => {
      const runner = db().getDataSource().createQueryRunner();
      await runner.connect();
      await runner.startTransaction(level);
      try {
        const [{ count }] = await runner.query(`SELECT count(*)::int AS count FROM ${table} WHERE on_call`);
        arrived();
        await gate;
        if (count > 1) await runner.query(`UPDATE ${table} SET on_call = false WHERE doctor = $1`, [doctor]);
        await runner.commitTransaction();
        return null;
      } catch (error) {
        await runner.rollbackTransaction().catch(() => undefined);
        return error;
      } finally {
        await runner.release();
      }
    };

    const race = async (level: 'READ COMMITTED' | 'SERIALIZABLE') => {
      await prepare();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let arrivals = 0;
      const arrived = () => { if (++arrivals === 2) release(); };
      return Promise.all([goOffDuty('alice', level, gate, arrived), goOffDuty('bob', level, gate, arrived)]);
    };

    const onCall = async (): Promise<number> => (await db().getDataSource().query(`SELECT count(*)::int AS count FROM ${table} WHERE on_call`))[0].count;

    afterEach(async () => {
      await db().getDataSource().query(`DROP TABLE IF EXISTS ${table}`);
    });

    it('debe usar READ COMMITTED por defecto', async () => {
      const [{ transaction_isolation }] = await db().getDataSource().query('SHOW transaction_isolation');
      expect(transaction_isolation).to.equal('read committed');
    });

    it('con READ COMMITTED ambas transacciones confirman y se rompe la regla de negocio', async () => {
      const results = await race('READ COMMITTED');
      expect(results).to.deep.equal([null, null]);
      expect(await onCall()).to.equal(0);
    });

    it('con SERIALIZABLE PostgreSQL aborta una con el error 40001 y se conserva la regla', async () => {
      const results = await race('SERIALIZABLE');
      const failures = results.filter((result) => result !== null) as any[];

      expect(failures).to.have.lengthOf(1);
      expect(failures[0].code).to.equal('40001');
      expect(isRetryableTransactionError(failures[0])).to.equal(true);
      expect(await onCall()).to.equal(1);
    });

    it('con SERIALIZABLE y reintento, la transacción abortada se repite y respeta la regla', async () => {
      await prepare();
      let release!: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      let arrivals = 0;
      const arrived = () => { if (++arrivals === 2) release(); };
      const attempts: Record<string, number> = { alice: 0, bob: 0 };

      const run = (doctor: string) => executeSerializableTransaction(async () => {
        attempts[doctor]++;
        const error = await goOffDuty(doctor, 'SERIALIZABLE', attempts[doctor] === 1 ? gate : Promise.resolve(), attempts[doctor] === 1 ? arrived : () => undefined);
        if (error) throw error;
      }, { maxRetries: 3, initialDelayMs: 10 });

      await Promise.all([run('alice'), run('bob')]);

      expect(attempts.alice + attempts.bob).to.equal(3);
      expect(await onCall()).to.equal(1);
    });
  });

  describe('límite de tareas activas por proyecto', () => {
    it('debe usar 5 como límite por defecto y permitir configurarlo', async () => {
      const { DEFAULT_MAX_ACTIVE_TASKS, maxActiveTasks } = await import('../../src/commands/active_limit');
      expect(DEFAULT_MAX_ACTIVE_TASKS).to.equal(5);
      await withLimit(3, async () => { expect(maxActiveTasks()).to.equal(3); });
      for (const invalid of ['', 'abc', '0', '-2']) {
        const previous = process.env.MAX_ACTIVE_TASKS_PER_PROJECT;
        process.env.MAX_ACTIVE_TASKS_PER_PROJECT = invalid;
        expect(maxActiveTasks(), invalid).to.equal(5);
        process.env.MAX_ACTIVE_TASKS_PER_PROJECT = previous;
      }
    });

    it('debe permitir iniciar tareas hasta el límite y responder 409 con la siguiente', async () => {
      await withLimit(2, async () => {
        const projectId = await newProject();
        const [a, b, c] = [await newTask(projectId), await newTask(projectId), await newTask(projectId)];

        expect((await start(a, projectId)).status).to.equal(200);
        expect((await start(b, projectId)).status).to.equal(200);
        const blocked = await start(c, projectId);

        expect(blocked.status).to.equal(409);
        expect(blocked.body.message).to.equal('Límite alcanzado: el proyecto ya posee 2 tareas activas en progreso.');
        expect((await request(app).get(`/api/tasks/${c}`).set(auth())).body.data.status).to.equal('Not-Started');
        expect(await activeCount(projectId)).to.equal(2);
      });
    });

    it('debe liberar cupo al completar una tarea y no contar las de otros proyectos', async () => {
      await withLimit(1, async () => {
        const projectId = await newProject();
        const otherId = await newProject();
        const [a, b, other] = [await newTask(projectId), await newTask(projectId), await newTask(otherId)];

        expect((await start(a, projectId)).status).to.equal(200);
        expect((await start(other, otherId)).status).to.equal(200);
        expect((await start(b, projectId)).status).to.equal(409);

        await request(app).put(`/api/tasks/${a}`).set(auth()).send({ name: await nameOf(a), project_id: projectId, status: 'Completed' });
        expect((await start(b, projectId)).status).to.equal(200);
      });
    });

    it('no debe bloquear volver a pedir el estado actual con el límite lleno', async () => {
      await withLimit(1, async () => {
        const projectId = await newProject();
        const taskId = await newTask(projectId);
        await start(taskId, projectId);
        expect((await start(taskId, projectId)).status).to.equal(200);
      });
    });

    it('debe respetar el límite al deshacer una finalización que reabriría la tarea', async () => {
      await withLimit(1, async () => {
        const projectId = await newProject();
        const [a, b] = [await newTask(projectId), await newTask(projectId)];

        await start(a, projectId);
        await request(app).put(`/api/tasks/${a}`).set(auth()).send({ name: await nameOf(a), project_id: projectId, status: 'Completed' });
        await start(b, projectId);

        const undo = await request(app).post(`/api/tasks/${a}/undo`).set(auth());
        expect(undo.status).to.equal(409);
        expect(undo.body.message).to.include('Límite alcanzado');
        expect((await request(app).get(`/api/tasks/${a}`).set(auth())).body.data.status).to.equal('Completed');
        expect(await activeCount(projectId)).to.equal(1);
      });
    });

    it('con peticiones simultáneas nunca debe superar el límite (sin sesgo de escritura)', async function () {
      this.timeout(30000);
      await withLimit(2, async () => {
        const projectId = await newProject();
        const taskIds = await Promise.all(Array.from({ length: 6 }, () => newTask(projectId)));

        const results = await Promise.all(taskIds.map((id) => start(id, projectId)));
        const statuses = results.map((res) => res.status).sort();

        expect(statuses.every((status) => status === 200 || status === 409)).to.equal(true);
        expect(await activeCount(projectId)).to.equal(2);
        expect(statuses.filter((status) => status === 200)).to.have.lengthOf(2);
      });
    });

    it('debe responder 409 de conflicto de concurrencia cuando se agotan los reintentos', async () => {
      const failing = { getDataSource: () => ({ transaction: async () => { throw Object.assign(new Error('could not serialize access'), { code: '40001' }); } }) } as any;
      const manager = new CommandManager(failing, { maxRetries: 2, initialDelayMs: 1, sleep: async () => undefined, logger: { warn: () => undefined } });

      let failure: unknown;
      try {
        await manager.run('t', null, new ChangeStatusCommand('t', Status.InProgress));
      } catch (error) {
        failure = error;
      }

      expect(failure).to.be.instanceOf(CommandError);
      expect((failure as CommandError).statusCode).to.equal(409);
      expect((failure as CommandError).message).to.include('conflicto con otra simultánea');
    });

    it('no debe usar SERIALIZABLE para los cambios que no entran en progreso', () => {
      expect(new ChangeStatusCommand('t', Status.InProgress).serializable).to.equal(true);
      expect(new ChangeStatusCommand('t', Status.Completed).serializable).to.equal(false);
      expect(new ChangeStatusCommand('t', Status.NotStarted).serializable).to.equal(false);
    });
  });

  describe('TaskTransactionService.assignTaskWithLimit', () => {
    const service = () => new TaskTransactionService(db().getDataSource());

    const failure = async (work: () => Promise<unknown>): Promise<any> => {
      try {
        await work();
      } catch (error) {
        return error;
      }
      return undefined;
    };

    it('debe crear la tarea asignada, en progreso y con la fecha real de inicio', async () => {
      const projectId = await newProject();
      const task = await service().assignTaskWithLimit(projectId, `Directa ${++counter}`, member.userId);

      expect(task).to.include({ status: 'In-Progress', project_id: projectId, user_id: member.userId });
      expect(task.actual_start_time).to.be.instanceOf(Date);
      expect(task.actual_end_time).to.equal(null);
    });

    it('debe lanzar errores de dominio para proyecto o usuario inexistentes y nombres inválidos', async () => {
      const projectId = await newProject();
      const ghost = '99999999-9999-4999-8999-999999999999';

      expect((await failure(() => service().assignTaskWithLimit(ghost, 'Nombre válido', member.userId))).message).to.equal('Proyecto no encontrado');
      expect((await failure(() => service().assignTaskWithLimit('abc', 'Nombre válido', member.userId))).message).to.equal('Proyecto no encontrado');
      expect((await failure(() => service().assignTaskWithLimit(projectId, 'Nombre válido', ghost))).message).to.equal('Usuario asignado no encontrado');
      expect((await failure(() => service().assignTaskWithLimit(projectId, 'ab', member.userId))).name).to.equal('ValidationError');
      expect((await failure(() => service().assignTaskWithLimit(projectId, 'Nombre válido', 'no-uuid'))).message).to.equal('Usuario asignado no encontrado');
    });

    it('debe lanzar ConflictError con un nombre repetido', async () => {
      const projectId = await newProject();
      const name = `Repetida ${++counter}`;
      await service().assignTaskWithLimit(projectId, name, member.userId);
      expect((await failure(() => service().assignTaskWithLimit(projectId, name, member.userId))).name).to.equal('ConflictError');
    });

    it('debe respetar el límite incluso con creaciones simultáneas', async function () {
      this.timeout(30000);
      await withLimit(3, async () => {
        const projectId = await newProject();
        const results = await Promise.allSettled(Array.from({ length: 8 }, () => service().assignTaskWithLimit(projectId, `Simultánea ${++counter}`, member.userId)));

        expect(results.filter((result) => result.status === 'fulfilled')).to.have.lengthOf(3);
        expect(await activeCount(projectId)).to.equal(3);
        const rejected = results.filter((result): result is PromiseRejectedResult => result.status === 'rejected');
        expect(rejected.every((result) => result.reason.name === 'ConflictError' || isRetryableTransactionError(result.reason))).to.equal(true);
      });
    });

    it('no debe dejar la tarea a medias cuando falla: la transacción se revierte', async () => {
      const projectId = await newProject();
      const name = `Revertida ${++counter}`;
      const before = await db().getRepository(Tasks).countBy({ project_id: projectId });
      await failure(() => service().assignTaskWithLimit(projectId, name, '99999999-9999-4999-8999-999999999999'));
      expect(await db().getRepository(Tasks).countBy({ project_id: projectId })).to.equal(before);
    });
  });

  describe('POST /api/projects/:id/active-tasks', () => {
    const create = (projectId: string, body: object = {}, as = token) =>
      request(app).post(`/api/projects/${projectId}/active-tasks`).set(auth(as)).send({ name: `Activa ${++counter}`, user_id: member.userId, ...body });

    it('debe responder 201 con la tarea en progreso y sin exponer archivos internos', async () => {
      const projectId = await newProject();
      const res = await create(projectId);

      expect(res.status).to.equal(201);
      expect(res.body.data).to.include({ status: 'In-Progress', project_id: projectId, user_id: member.userId });
      expect(res.body.data.attachments).to.deep.equal([]);
      expect(res.body.data).to.not.have.property('supported_files');
    });

    it('debe notificar la creación y la asignación', async () => {
      const projectId = await newProject();
      const enqueue = NotificationUtil.enqueueEmails as sinon.SinonStub;
      enqueue.resetHistory();
      await create(projectId);
      expect(enqueue.callCount).to.equal(2);
    });

    it('debe responder 409 al alcanzar el límite', async () => {
      await withLimit(1, async () => {
        const projectId = await newProject();
        expect((await create(projectId)).status).to.equal(201);
        const res = await create(projectId);
        expect(res.status).to.equal(409);
        expect(res.body.message).to.equal('Límite alcanzado: el proyecto ya posee 1 tareas activas en progreso.');
      });
    });

    it('debe responder 404, 400 y 409 según el caso', async () => {
      const projectId = await newProject();
      const ghost = '99999999-9999-4999-8999-999999999999';

      expect((await create(ghost)).status).to.equal(404);
      expect((await create('abc')).status).to.equal(404);
      expect((await create(projectId, { user_id: ghost })).status).to.equal(404);
      expect((await create(projectId, { name: 'ab' })).status).to.equal(400);
      expect((await create(projectId, { user_id: 'no-uuid' })).status).to.equal(400);
      expect((await create(projectId, { user_id: undefined })).status).to.equal(400);

      const name = `Duplicada ${++counter}`;
      expect((await create(projectId, { name })).status).to.equal(201);
      expect((await create(projectId, { name })).status).to.equal(409);
    });

    it('debe exigir autenticación y el permiso add_task', async () => {
      const projectId = await newProject();
      expect((await request(app).post(`/api/projects/${projectId}/active-tasks`).send({ name: 'Sin token', user_id: member.userId })).status).to.equal(401);
      expect((await create(projectId, {}, member.token)).status).to.equal(403);
    });

    it('debe quedar registrada para el actor autenticado', async () => {
      const projectId = await newProject();
      const task = (await create(projectId)).body.data;
      const row = await db().getRepository(Tasks).findOneByOrFail({ task_id: task.task_id });
      expect(row.user_id).to.equal(member.userId);
      expect(testState.adminUserId).to.be.a('string');
    });
  });
});
