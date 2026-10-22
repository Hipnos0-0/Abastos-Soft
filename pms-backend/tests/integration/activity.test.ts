// tests/integration/activity.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { Queue, Worker } from 'bullmq';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { NotificationUtil, REDIS_CONNECTION } from '../../src/utils/notification_util';
import { ACTIVITY_QUEUE, ActivityLog } from '../../src/utils/activity_log';
import { ActivityLoggerService } from '../../src/engines/activity_logger_service';
import { processActivityJob } from '../../src/workers/activity_processor';
import { CacheUtil } from '../../src/utils/cache_util';

const redisAvailable = async (): Promise<boolean> => {
  new CacheUtil();
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await CacheUtil.set('TestActivity', 'ping', { ok: true })) {
      await CacheUtil.remove('TestActivity', 'ping');
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
};

const until = async <T>(read: () => Promise<T>, done: (value: T) => boolean, timeoutMs = 8000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    value = await read();
  }
  return value;
};

describe('Pruebas de integración: registro de actividad (cola + LevelDB)', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let directory: string;
  let service: ActivityLoggerService;
  let worker: Worker | null = null;
  let counter = 0;

  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const activity = (taskId: string, query = '', as = token) => request(app).get(`/api/tasks/${taskId}/activity${query}`).set(auth(as));
  const actions = async (taskId: string, expected: number): Promise<string[]> => {
    const events = await until(async () => (await activity(taskId)).body.data as any[], (list) => list.length >= expected);
    return events.map((event) => event.action);
  };
  const startWorker = () => {
    worker = new Worker(ACTIVITY_QUEUE, (job) => processActivityJob(job, service), {
      connection: { ...REDIS_CONNECTION, maxRetriesPerRequest: null },
      prefix: process.env.QUEUE_PREFIX
    });
  };
  const stopWorker = async () => {
    await worker?.close();
    worker = null;
  };

  before(async function () {
    this.timeout(30000);
    if (!(await redisAvailable())) this.skip();

    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    process.env.ACTIVITY_LOG = 'true';
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-activity-it-'));
    service = new ActivityLoggerService(path.join(directory, 'db'));
    await service.open();

    const queue = new Queue(ACTIVITY_QUEUE, { connection: REDIS_CONNECTION, prefix: process.env.QUEUE_PREFIX });
    await queue.obliterate({ force: true });
    await queue.close();
    startWorker();

    token = await adminToken();
    member = await createRoleAndUser(token, 'miembroact', 'get_details_task');
    projectId = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Actividad', user_ids: [member.userId] })).body.data.project_id;
  });

  after(async function () {
    this.timeout(30000);
    sinon.restore();
    process.env.ACTIVITY_LOG = 'false';
    delete process.env.ACTIVITY_QUERY_TIMEOUT_MS;
    await stopWorker();
    await ActivityLog.close();
    if (token) {
      await request(app).delete(`/api/projects/${projectId}`).set(auth());
      await request(app).delete(`/api/users/${member.userId}`).set(auth());
      await request(app).delete(`/api/roles/${member.roleId}`).set(auth());
    }
    if (service) await service.close();
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  });

  const newTask = async (): Promise<string> =>
    (await request(app).post('/api/tasks').set(auth()).send({ name: `Actividad ${++counter}`, project_id: projectId })).body.data.task_id;

  it('debe registrar la creación de la tarea con su autor y datos', async () => {
    const taskId = await newTask();
    const events = await until(async () => (await activity(taskId)).body.data as any[], (list) => list.length >= 1);

    expect(events).to.have.lengthOf(1);
    expect(events[0]).to.include({ taskId, action: 'task.created' });
    expect(events[0].userId).to.be.a('string');
    expect(events[0].details.projectId).to.equal(projectId);
  });

  it('debe registrar estado, asignación, comentario, adjunto, deshacer y borrado, del más reciente al más antiguo', async () => {
    const taskId = await newTask();
    const name = (await request(app).get(`/api/tasks/${taskId}`).set(auth())).body.data.name;

    await request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name, project_id: projectId, status: 'In-Progress' });
    await request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name, project_id: projectId, user_id: member.userId });
    await request(app).post('/api/comments').set(auth()).send({ comment: 'Hola', task_id: taskId });
    await request(app).post(`/api/tasks/${taskId}/attachments`).set(auth()).attach('file', Buffer.from('contenido'), 'nota.txt');
    await request(app).post(`/api/tasks/${taskId}/undo`).set(auth());

    const list = await actions(taskId, 6);
    expect(list).to.deep.equal(['task.undone', 'attachment.added', 'comment.created', 'task.assigned', 'task.status_changed', 'task.created']);

    const detail = (await activity(taskId)).body.data;
    const status = detail.find((event: any) => event.action === 'task.status_changed');
    expect(status.details).to.deep.equal({ from: 'Not-Started', to: 'In-Progress' });
    expect(detail.find((event: any) => event.action === 'task.assigned').details).to.deep.equal({ from: null, to: member.userId });
    expect(detail.find((event: any) => event.action === 'attachment.added').details).to.deep.equal({ name: 'nota.txt' });
  });

  it('debe registrar el borrado de una archivo y de la tarea, y conservar el historial de una tarea borrada', async () => {
    const taskId = await newTask();
    const file = (await request(app).post(`/api/tasks/${taskId}/attachments`).set(auth()).attach('file', Buffer.from('x'), 'x.txt')).body.data;
    await request(app).delete(`/api/tasks/${taskId}/attachments/${file.id}`).set(auth());
    await request(app).delete(`/api/tasks/${taskId}`).set(auth());

    const events = await until(() => ActivityLog.history(taskId, 10), (list) => list.length >= 4);
    expect(events.map((event) => event.action)).to.deep.equal(['task.deleted', 'attachment.removed', 'attachment.added', 'task.created']);
    expect((await activity(taskId)).status).to.equal(404);
  });

  it('debe respetar el parámetro limit y acotarlo a un máximo', async () => {
    const taskId = await newTask();
    const name = (await request(app).get(`/api/tasks/${taskId}`).set(auth())).body.data.name;
    await request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name, project_id: projectId, status: 'In-Progress' });
    await request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name, project_id: projectId, status: 'Completed' });
    await actions(taskId, 3);

    const limited = await activity(taskId, '?limit=2');
    expect(limited.body.data.map((event: any) => event.action)).to.deep.equal(['task.status_changed', 'task.status_changed']);
    expect(limited.body.meta).to.deep.equal({ limit: 2, count: 2 });

    expect((await activity(taskId, '?limit=0')).body.meta.limit).to.equal(1);
    expect((await activity(taskId, '?limit=100000')).body.meta.limit).to.equal(100);
    expect((await activity(taskId, '?limit=abc')).body.meta.limit).to.equal(50);
  });

  it('debe aislar el historial de cada tarea', async () => {
    const first = await newTask();
    const second = await newTask();
    await actions(first, 1);
    await actions(second, 1);

    expect((await activity(first)).body.data.every((event: any) => event.taskId === first)).to.equal(true);
    expect((await activity(second)).body.data.every((event: any) => event.taskId === second)).to.equal(true);
  });

  it('debe responder 404 para tareas inexistentes o ids inválidos', async () => {
    expect((await activity('99999999-9999-4999-8999-999999999999')).status).to.equal(404);
    expect((await activity('abc')).status).to.equal(404);
  });

  it('debe exigir autenticación y el permiso get_details_task', async () => {
    const taskId = await newTask();
    expect((await request(app).get(`/api/tasks/${taskId}/activity`)).status).to.equal(401);
    expect((await activity(taskId, '', member.token)).status).to.equal(200);

    const blind = await createRoleAndUser(token, 'ciegoact', 'get_all_tasks');
    try {
      expect((await activity(taskId, '', blind.token)).status).to.equal(403);
    } finally {
      await request(app).delete(`/api/users/${blind.userId}`).set(auth());
      await request(app).delete(`/api/roles/${blind.roleId}`).set(auth());
    }
  });

  it('debe responder 503 cuando el worker de actividad no está activo, sin colgar la petición', async function () {
    this.timeout(10000);
    const taskId = await newTask();
    await actions(taskId, 1);
    await stopWorker();
    process.env.ACTIVITY_QUERY_TIMEOUT_MS = '400';

    try {
      const started = Date.now();
      const res = await activity(taskId);
      expect(res.status).to.equal(503);
      expect(res.body.message).to.equal('El servicio de actividad no está disponible');
      expect(Date.now() - started).to.be.lessThan(3000);
    } finally {
      delete process.env.ACTIVITY_QUERY_TIMEOUT_MS;
      startWorker();
    }
  });

  it('debe conservar los eventos encolados mientras el worker estaba caído y escribirlos al volver', async function () {
    this.timeout(15000);
    const taskId = await newTask();
    await actions(taskId, 1);
    await stopWorker();
    await ActivityLog.record(taskId, member.userId, 'evento.pendiente');
    startWorker();

    const list = await until(() => ActivityLog.history(taskId, 10), (events) => events.some((event) => event.action === 'evento.pendiente'));
    expect(list[0].action).to.equal('evento.pendiente');
  });

  it('no debe romper la petición si falla el encolado de actividad', async () => {
    const add = sinon.stub(Queue.prototype, 'add').rejects(new Error('Redis caído'));
    try {
      const res = await request(app).post('/api/tasks').set(auth()).send({ name: `Sin actividad ${++counter}`, project_id: projectId });
      expect(res.status).to.equal(201);
    } finally {
      add.restore();
    }
  });

  it('debe ignorar el registro cuando ACTIVITY_LOG es false', async () => {
    process.env.ACTIVITY_LOG = 'false';
    const add = sinon.spy(Queue.prototype, 'add');
    try {
      await ActivityLog.record('99999999-9999-4999-8999-999999999999', member.userId, 'no.debe.encolarse');
      expect(add.called).to.equal(false);
    } finally {
      add.restore();
      process.env.ACTIVITY_LOG = 'true';
    }
  });

  it('no debe encolar eventos sin tarea o sin usuario', async () => {
    const add = sinon.spy(Queue.prototype, 'add');
    try {
      await ActivityLog.record('', member.userId, 'x');
      await ActivityLog.record('99999999-9999-4999-8999-999999999999', '', 'x');
      expect(add.called).to.equal(false);
    } finally {
      add.restore();
    }
  });
});
