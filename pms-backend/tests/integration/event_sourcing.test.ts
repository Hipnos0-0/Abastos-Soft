// tests/integration/event_sourcing.test.ts
import { randomUUID } from 'crypto';
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { NotificationUtil } from '../../src/utils/notification_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Tasks } from '../../src/components/tasks/tasks_entity';
import { APPEND_ONLY_TRIGGER, TASK_TRIGGER, installChangeCapture } from '../../src/events/cdc_setup';
import { PgEventStore } from '../../src/events/pg_event_store';
import { ProjectAnalyticsProjector, replay } from '../../src/events/stream_processor';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe('Pruebas de integración: CDC, Event Store en PostgreSQL y proyecciones', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let blind: { roleId: string; userId: string; email: string; token: string };
  const projectIds: string[] = [];
  const names = new Map<string, string>();
  let counter = 0;

  const db = () => new DatabaseUtil();
  const store = () => new PgEventStore(db().getDataSource());
  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const types = async (taskId: string): Promise<string[]> => (await store().loadAggregateStream(taskId)).map((event) => event.eventType);
  const newProject = async (): Promise<string> => {
    const id = (await request(app).post('/api/projects').set(auth()).send({ name: `Proyecto Ev ${++counter}`, user_ids: [member.userId] })).body.data.project_id;
    projectIds.push(id);
    return id;
  };
  const newTask = async (projectId: string, extra: object = {}): Promise<string> => {
    const name = `Tarea Ev ${++counter}`;
    const id = (await request(app).post('/api/tasks').set(auth()).send({ name, project_id: projectId, ...extra })).body.data.task_id;
    names.set(id, name);
    return id;
  };
  const put = (taskId: string, projectId: string, body: object = {}) =>
    request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name: names.get(taskId), project_id: projectId, ...body });
  const metrics = (projectId: string, query = '', as = token) => request(app).get(`/api/projects/${projectId}/metrics${query}`).set(auth(as));
  const taskEvents = (taskId: string, query = '', as = token) => request(app).get(`/api/tasks/${taskId}/events${query}`).set(auth(as));
  const rowsByStatus = async (projectId: string) => {
    const rows = await db().getDataSource().query('SELECT status::text AS status, count(*)::int AS count FROM tasks WHERE project_id = $1 GROUP BY status', [projectId]);
    return Object.fromEntries(rows.map((row: any) => [row.status, row.count]));
  };

  before(async () => {
    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembroev', 'get_details_task,get_details_project');
    blind = await createRoleAndUser(token, 'ciegoev', 'get_all_tasks');
  });

  after(async () => {
    sinon.restore();
    for (const id of projectIds) await request(app).delete(`/api/projects/${id}`).set(auth());
    for (const user of [member, blind]) {
      await request(app).delete(`/api/users/${user.userId}`).set(auth());
      await request(app).delete(`/api/roles/${user.roleId}`).set(auth());
    }
  });

  describe('captura de cambios (CDC por triggers)', () => {
    it('debe capturar la creación con los datos de la tarea', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId, { user_id: member.userId, priority: 'High' });
      const [created] = await store().loadAggregateStream(taskId);

      expect(created.eventType).to.equal('TaskCreated');
      expect(created.projectId).to.equal(projectId);
      expect(created.eventId).to.match(/^[0-9a-f-]{36}$/);
      expect(created.payload).to.deep.equal({ title: names.get(taskId), projectId, assignedUserId: member.userId, status: 'Not-Started', priority: 'High' });
      expect(created.timestamp.getTime()).to.be.closeTo(Date.now(), 10_000);
    });

    it('debe capturar los cambios de estado y la finalización como evento propio', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await put(taskId, projectId, { status: 'In-Progress' });
      await put(taskId, projectId, { status: 'Completed' });

      expect(await types(taskId)).to.deep.equal(['TaskCreated', 'TaskStatusChanged', 'TaskStatusChanged', 'TaskCompleted']);
      const events = await store().loadAggregateStream(taskId);
      expect(events[1].payload).to.deep.equal({ oldStatus: 'Not-Started', newStatus: 'In-Progress' });
      expect(events[3].payload).to.deep.equal({ oldStatus: 'In-Progress', newStatus: 'Completed' });
    });

    it('debe capturar la asignación y la desasignación', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await put(taskId, projectId, { user_id: member.userId });
      await put(taskId, projectId, { user_id: null });

      const events = (await store().loadAggregateStream(taskId)).slice(1);
      expect(events.map((event) => event.eventType)).to.deep.equal(['TaskAssigned', 'TaskAssigned']);
      expect(events[0].payload).to.deep.equal({ oldUserId: null, newUserId: member.userId });
      expect(events[1].payload).to.deep.equal({ oldUserId: member.userId, newUserId: null });
    });

    it('debe capturar los cambios de datos y no generar eventos cuando nada cambia', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await put(taskId, projectId, { description: 'misma' });
      const before = (await types(taskId)).length;

      await put(taskId, projectId, { description: 'misma' });
      expect((await types(taskId)).length).to.equal(before);

      await put(taskId, projectId, { priority: 'High' });
      const events = await store().loadAggregateStream(taskId);
      expect(events[events.length - 1].eventType).to.equal('TaskUpdated');
      expect(events[events.length - 1].payload).to.include({ priority: 'High', title: names.get(taskId) });
    });

    it('debe capturar el movimiento de una tarea entre proyectos', async () => {
      const from = await newProject();
      const to = await newProject();
      const taskId = await newTask(from);
      await put(taskId, to);

      const moved = (await store().loadAggregateStream(taskId)).find((event) => event.eventType === 'TaskMoved');
      expect(moved?.projectId).to.equal(to);
      expect(moved?.payload).to.deep.equal({ fromProjectId: from, toProjectId: to });
    });

    it('debe capturar el borrado con los últimos valores de la tarea', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId, { user_id: member.userId });
      await put(taskId, projectId, { status: 'In-Progress' });
      await request(app).delete(`/api/tasks/${taskId}`).set(auth());

      const events = await store().loadAggregateStream(taskId);
      const deleted = events[events.length - 1];
      expect(deleted.eventType).to.equal('TaskDeleted');
      expect(deleted.payload).to.deep.equal({ title: names.get(taskId), projectId, assignedUserId: member.userId, status: 'In-Progress' });
    });

    it('debe capturar los borrados en cascada al eliminar un proyecto', async () => {
      const projectId = await newProject();
      const [a, b] = [await newTask(projectId), await newTask(projectId)];
      await request(app).delete(`/api/projects/${projectId}`).set(auth());

      expect(await types(a)).to.include('TaskDeleted');
      expect(await types(b)).to.include('TaskDeleted');
    });

    it('debe capturar también los cambios que no pasan por TypeORM save (deshacer y SQL directo)', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await put(taskId, projectId, { status: 'In-Progress' });
      await request(app).post(`/api/tasks/${taskId}/undo`).set(auth());
      await db().getDataSource().query(`UPDATE tasks SET status = 'Completed' WHERE task_id = $1`, [taskId]);

      const changes = (await store().loadAggregateStream(taskId)).filter((event) => event.eventType === 'TaskStatusChanged').map((event) => event.payload.newStatus);
      expect(changes).to.deep.equal(['In-Progress', 'Not-Started', 'Completed']);
    });

    it('debe emitir los eventos de una misma modificación en un orden estable con secuencia creciente', async () => {
      const from = await newProject();
      const to = await newProject();
      const taskId = await newTask(from);
      await db().getDataSource().query(
        `UPDATE tasks SET project_id = $2, status = 'Completed', user_id = $3, name = name || 'x' WHERE task_id = $1`,
        [taskId, to, member.userId]
      );

      const events = (await store().loadAggregateStream(taskId)).slice(1);
      expect(events.map((event) => event.eventType)).to.deep.equal(['TaskMoved', 'TaskStatusChanged', 'TaskCompleted', 'TaskAssigned', 'TaskUpdated']);
      const sequences = events.map((event) => event.sequence as number);
      expect(sequences).to.deep.equal([...sequences].sort((a, b) => a - b));
    });

    it('no debe dejar eventos de una transacción revertida', async () => {
      const projectId = await newProject();
      const taskId = randomUUID();
      const runner = db().getDataSource().createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      await runner.query(`INSERT INTO tasks (task_id, name, project_id) VALUES ($1, $2, $3)`, [taskId, `Revertida ${++counter}`, projectId]);
      expect((await runner.query('SELECT count(*)::int AS count FROM domain_events WHERE aggregate_id = $1', [taskId]))[0].count).to.equal(1);
      await runner.rollbackTransaction();
      await runner.release();

      expect(await types(taskId)).to.deep.equal([]);
    });
  });

  describe('Event Store de solo anexar', () => {
    it('debe rechazar UPDATE y DELETE sobre los eventos', async () => {
      const taskId = await newTask(await newProject());
      for (const sql of [
        `UPDATE domain_events SET event_type = 'Falso' WHERE aggregate_id = $1`,
        `DELETE FROM domain_events WHERE aggregate_id = $1`
      ]) {
        let code = '';
        try {
          await db().getDataSource().query(sql, [taskId]);
        } catch (error: any) {
          code = error.code ?? error.driverError?.code;
        }
        expect(code, sql).to.equal('55000');
      }
      expect(await types(taskId)).to.deep.equal(['TaskCreated']);
    });

    it('debe permitir anexar eventos nuevos', async () => {
      const taskId = randomUUID();
      await db().getDataSource().query(`INSERT INTO domain_events (event_type, aggregate_id, payload) VALUES ('Manual', $1, '{}')`, [taskId]);
      expect(await types(taskId)).to.deep.equal(['Manual']);
    });
  });

  describe('instalación y relleno de la captura', () => {
    const triggerCount = async (name: string): Promise<number> =>
      (await db().getDataSource().query('SELECT count(*)::int AS count FROM pg_trigger WHERE tgname = $1 AND NOT tgisinternal', [name]))[0].count;

    it('debe tener instalados los dos triggers, una sola vez cada uno', async () => {
      expect(await triggerCount(TASK_TRIGGER)).to.equal(1);
      expect(await triggerCount(APPEND_ONLY_TRIGGER)).to.equal(1);
    });

    it('debe poder reinstalarse varias veces, incluso a la vez, sin duplicar eventos', async () => {
      await Promise.all([installChangeCapture(db().getDataSource()), installChangeCapture(db().getDataSource()), installChangeCapture(db().getDataSource())]);

      expect(await triggerCount(TASK_TRIGGER)).to.equal(1);
      const taskId = await newTask(await newProject());
      expect(await types(taskId)).to.deep.equal(['TaskCreated']);
    });

    it('debe rellenar el historial de las tareas anteriores a la captura, sin duplicar al repetir', async () => {
      const projectId = await newProject();
      await db().getDataSource().query(`ALTER TABLE tasks DISABLE TRIGGER ${TASK_TRIGGER}`);
      let taskId: string;
      try {
        const row = await db().getRepository(Tasks).save(db().getRepository(Tasks).create({ name: `Antigua ${++counter}`, project_id: projectId, status: 'In-Progress' as any }));
        taskId = row.task_id;
      } finally {
        await db().getDataSource().query(`ALTER TABLE tasks ENABLE TRIGGER ${TASK_TRIGGER}`);
      }
      expect(await types(taskId)).to.deep.equal([]);

      await installChangeCapture(db().getDataSource());
      await installChangeCapture(db().getDataSource());

      const events = await store().loadAggregateStream(taskId);
      expect(events.map((event) => event.eventType)).to.deep.equal(['TaskCreated', 'TaskStatusChanged']);
      expect(events.every((event) => event.payload.backfilled === true)).to.equal(true);

      const projector = new ProjectAnalyticsProjector();
      replay(events, projector);
      expect(projector.getMetrics()).to.include({ inProgressTasks: 1, totalProcessed: 1 });
    });
  });

  describe('GET /api/projects/:id/metrics', () => {
    it('debe coincidir con el estado real de las tareas (consistencia de la proyección)', async () => {
      const projectId = await newProject();
      const [a, b, c, d] = [await newTask(projectId), await newTask(projectId), await newTask(projectId), await newTask(projectId)];
      await put(b, projectId, { status: 'In-Progress' });
      await put(c, projectId, { status: 'In-Progress' });
      await put(c, projectId, { status: 'Completed' });
      await request(app).delete(`/api/tasks/${d}`).set(auth());
      expect(a).to.be.a('string');

      const res = await metrics(projectId);
      const truth = await rowsByStatus(projectId);

      expect(res.status).to.equal(200);
      expect(res.body.data.metrics).to.deep.equal({
        activeTasks: (truth['Not-Started'] ?? 0) + (truth['In-Progress'] ?? 0),
        completedTasks: truth['Completed'] ?? 0,
        totalProcessed: 3,
        notStartedTasks: truth['Not-Started'] ?? 0,
        inProgressTasks: truth['In-Progress'] ?? 0
      });
      expect(res.body.data.metrics).to.include({ activeTasks: 2, completedTasks: 1, inProgressTasks: 1 });
      expect(res.body.data).to.include({ projectId, asOf: null });
      expect(res.body.data.eventsProcessed).to.be.greaterThan(5);
    });

    it('debe seguir a las tareas que cambian de proyecto', async () => {
      const from = await newProject();
      const to = await newProject();
      const [a, b] = [await newTask(from), await newTask(from)];
      await put(a, from, { status: 'In-Progress' });
      await put(a, to);

      expect((await metrics(from)).body.data.metrics).to.include({ totalProcessed: 1, notStartedTasks: 1 });
      expect((await metrics(to)).body.data.metrics).to.include({ totalProcessed: 1, inProgressTasks: 1 });
      expect(b).to.be.a('string');
    });

    it('debe calcular el estado en un instante pasado (viaje en el tiempo)', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await sleep(150);
      const afterCreate = new Date().toISOString();
      await sleep(150);
      await put(taskId, projectId, { status: 'In-Progress' });
      await sleep(150);
      const afterStart = new Date().toISOString();
      await sleep(150);
      await put(taskId, projectId, { status: 'Completed' });

      expect((await metrics(projectId, `?asOf=${encodeURIComponent(afterCreate)}`)).body.data.metrics).to.include({ notStartedTasks: 1, inProgressTasks: 0, completedTasks: 0 });
      expect((await metrics(projectId, `?asOf=${encodeURIComponent(afterStart)}`)).body.data.metrics).to.include({ notStartedTasks: 0, inProgressTasks: 1, completedTasks: 0 });
      expect((await metrics(projectId)).body.data.metrics).to.include({ completedTasks: 1 });
      expect((await metrics(projectId, '?asOf=2000-01-01T00:00:00Z')).body.data.metrics.totalProcessed).to.equal(0);
      expect((await metrics(projectId, `?asOf=${encodeURIComponent(afterStart)}`)).body.data.asOf).to.equal(afterStart);
    });

    it('debe agrupar creaciones y finalizaciones en ventanas fijas', async () => {
      const projectId = await newProject();
      const [a, b] = [await newTask(projectId), await newTask(projectId)];
      await put(a, projectId, { status: 'In-Progress' });
      await put(a, projectId, { status: 'Completed' });

      const res = await metrics(projectId, '?windowMinutes=60');
      const totals = res.body.data.windows.reduce((sum: any, window: any) => ({
        created: sum.created + window.counts.TaskCreated, completed: sum.completed + window.counts.TaskCompleted
      }), { created: 0, completed: 0 });

      expect(res.body.data.windowMinutes).to.equal(60);
      expect(totals).to.deep.equal({ created: 2, completed: 1 });
      expect(b).to.be.a('string');
    });

    it('debe validar los parámetros y responder 404, 401 y 403 según corresponda', async () => {
      const projectId = await newProject();

      expect((await metrics(projectId, '?asOf=ayer')).status).to.equal(400);
      expect((await metrics(projectId, '?asOf=12345')).status).to.equal(400);
      for (const bad of ['0', 'abc', '1441', '1.5', '-5']) {
        expect((await metrics(projectId, `?windowMinutes=${bad}`)).status, bad).to.equal(400);
      }
      expect((await metrics('99999999-9999-4999-8999-999999999999')).status).to.equal(404);
      expect((await metrics('abc')).status).to.equal(404);
      expect((await request(app).get(`/api/projects/${projectId}/metrics`)).status).to.equal(401);
      expect((await metrics(projectId, '', blind.token)).status).to.equal(403);
      expect((await metrics(projectId, '', member.token)).status).to.equal(200);
    });

    it('debe responder con ceros en un proyecto sin tareas', async () => {
      const res = await metrics(await newProject());
      expect(res.body.data.metrics).to.deep.equal({ activeTasks: 0, completedTasks: 0, totalProcessed: 0, notStartedTasks: 0, inProgressTasks: 0 });
    });
  });

  describe('GET /api/tasks/:id/events', () => {
    it('debe devolver el flujo en orden cronológico con el estado reconstruido', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId, { user_id: member.userId });
      await put(taskId, projectId, { status: 'In-Progress' });

      const res = await taskEvents(taskId);
      expect(res.status).to.equal(200);
      expect(res.body.data.events.map((event: any) => event.eventType)).to.deep.equal(['TaskCreated', 'TaskStatusChanged']);
      expect(res.body.data.state).to.include({ exists: true, deleted: false, title: names.get(taskId), status: 'In-Progress', assignedUserId: member.userId, projectId, version: 2 });
      const sequences = res.body.data.events.map((event: any) => event.sequence);
      expect(sequences[0]).to.be.lessThan(sequences[1]);
    });

    it('debe reconstruir el estado de la tarea en un instante pasado', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await sleep(150);
      const beforeStart = new Date().toISOString();
      await sleep(150);
      await put(taskId, projectId, { status: 'In-Progress' });

      const past = await taskEvents(taskId, `?asOf=${encodeURIComponent(beforeStart)}`);
      expect(past.body.data.state).to.include({ status: 'Not-Started', version: 1 });
      expect(past.body.data.events).to.have.lengthOf(1);
      expect((await taskEvents(taskId)).body.data.state.status).to.equal('In-Progress');
    });

    it('debe paginar con limit y afterSeq sin perder el estado completo', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await put(taskId, projectId, { status: 'In-Progress' });
      await put(taskId, projectId, { status: 'Completed' });

      const first = await taskEvents(taskId, '?limit=2');
      expect(first.body.data.events).to.have.lengthOf(2);
      expect(first.body.meta.nextAfterSeq).to.be.a('number');

      const second = await taskEvents(taskId, `?limit=2&afterSeq=${first.body.meta.nextAfterSeq}`);
      expect(second.body.data.events.map((event: any) => event.eventType)).to.deep.equal(['TaskStatusChanged', 'TaskCompleted']);
      expect(second.body.data.state.status).to.equal('Completed');
      expect(second.body.meta.nextAfterSeq).to.not.equal(null);

      const empty = await taskEvents(taskId, `?afterSeq=${second.body.meta.nextAfterSeq}`);
      expect(empty.body.data.events).to.deep.equal([]);
    });

    it('debe conservar la historia de una tarea eliminada', async () => {
      const projectId = await newProject();
      const taskId = await newTask(projectId);
      await request(app).delete(`/api/tasks/${taskId}`).set(auth());

      const res = await taskEvents(taskId);
      expect(res.status).to.equal(200);
      expect(res.body.data.state).to.include({ exists: false, deleted: true });
      expect(res.body.data.events.map((event: any) => event.eventType)).to.deep.equal(['TaskCreated', 'TaskDeleted']);
    });

    it('debe validar los parámetros y responder 404, 401 y 403 según corresponda', async () => {
      const taskId = await newTask(await newProject());

      expect((await taskEvents(taskId, '?asOf=ayer')).status).to.equal(400);
      expect((await taskEvents(taskId, '?afterSeq=-1')).status).to.equal(400);
      expect((await taskEvents(taskId, '?afterSeq=abc')).status).to.equal(400);
      expect((await taskEvents('99999999-9999-4999-8999-999999999999')).status).to.equal(404);
      expect((await taskEvents('abc')).status).to.equal(404);
      expect((await request(app).get(`/api/tasks/${taskId}/events`)).status).to.equal(401);
      expect((await taskEvents(taskId, '', blind.token)).status).to.equal(403);
      expect((await taskEvents(taskId, '', member.token)).status).to.equal(200);
    });

    it('debe acotar el límite entre 1 y 500', async () => {
      const taskId = await newTask(await newProject());
      expect((await taskEvents(taskId, '?limit=0')).body.meta.limit).to.equal(1);
      expect((await taskEvents(taskId, '?limit=99999')).body.meta.limit).to.equal(500);
      expect((await taskEvents(taskId, '?limit=abc')).body.meta.limit).to.equal(100);
    });
  });
});
