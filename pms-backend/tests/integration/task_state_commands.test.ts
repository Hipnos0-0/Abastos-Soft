// tests/integration/task_state_commands.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { testState } from '../helpers/state';
import { NotificationUtil } from '../../src/utils/notification_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Tasks, Status } from '../../src/components/tasks/tasks_entity';
import { TaskHistory } from '../../src/components/tasks/task_history_entity';
import { ChangeStatusCommand, Command, CommandManager, lockTask } from '../../src/commands/task_commands';

describe('Pruebas de integración: estados de tarea (State) y deshacer (Command)', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let counter = 0;
  let enqueue: sinon.SinonStub;

  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const db = () => new DatabaseUtil();
  const newTask = async (extra: object = {}): Promise<string> => {
    const res = await request(app).post('/api/tasks').set(auth()).send({ name: `Tarea estados ${++counter}`, project_id: projectId, ...extra });
    return res.body.data.task_id;
  };
  const taskName = async (taskId: string): Promise<string> =>
    (await request(app).get(`/api/tasks/${taskId}`).set(auth())).body.data.name;
  const put = async (taskId: string, body: object = {}) =>
    request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name: await taskName(taskId), project_id: projectId, ...body });
  const get = async (taskId: string) => (await request(app).get(`/api/tasks/${taskId}`).set(auth())).body.data;
  const undo = (taskId: string, as = token) => request(app).post(`/api/tasks/${taskId}/undo`).set(auth(as));
  const historyCount = (taskId: string) => db().getRepository(TaskHistory).count({ where: { task_id: taskId } });

  before(async () => {
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembroest', 'get_details_task');
    const project = await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Estados', user_ids: [member.userId] });
    projectId = project.body.data.project_id;
  });

  beforeEach(() => {
    enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async () => {
    await request(app).delete(`/api/projects/${projectId}`).set(auth());
    await request(app).delete(`/api/users/${member.userId}`).set(auth());
    await request(app).delete(`/api/roles/${member.roleId}`).set(auth());
  });

  describe('estado inicial', () => {
    it('debe crear la tarea en No iniciada y sin fechas reales', async () => {
      const task = await get(await newTask());
      expect(task).to.include({ status: 'Not-Started', actual_start_time: null, actual_end_time: null });
    });

    it('debe aceptar el estado inicial explícito y rechazar cualquier otro con 400', async () => {
      const ok = await request(app).post('/api/tasks').set(auth()).send({ name: 'Inicial explícito', project_id: projectId, status: 'Not-Started' });
      const bad = await request(app).post('/api/tasks').set(auth()).send({ name: 'Inicial completada', project_id: projectId, status: 'Completed' });

      expect(ok.status).to.equal(201);
      expect(bad.status).to.equal(400);
      expect(bad.body.message).to.equal('Una tarea nueva debe iniciar en Not-Started');
    });
  });

  describe('transiciones', () => {
    it('debe registrar la fecha real de inicio al pasar a En progreso', async () => {
      const taskId = await newTask();
      const before = Date.now();
      const res = await put(taskId, { status: 'In-Progress' });

      expect(res.status).to.equal(200);
      expect(res.body.data.status).to.equal('In-Progress');
      expect(new Date(res.body.data.actual_start_time).getTime()).to.be.within(before - 1000, Date.now() + 1000);
      expect(res.body.data.actual_end_time).to.equal(null);
    });

    it('debe registrar el fin al completar y conservar la fecha de inicio', async () => {
      const taskId = await newTask();
      const started = (await put(taskId, { status: 'In-Progress' })).body.data.actual_start_time;
      const done = (await put(taskId, { status: 'Completed' })).body.data;

      expect(done.status).to.equal('Completed');
      expect(done.actual_start_time).to.equal(started);
      expect(done.actual_end_time).to.be.a('string');
    });

    it('debe reabrir una tarea completada, borrando el fin y conservando el inicio', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      const completed = (await put(taskId, { status: 'Completed' })).body.data;
      const reopened = (await put(taskId, { status: 'In-Progress' })).body.data;

      expect(reopened.actual_end_time).to.equal(null);
      expect(reopened.actual_start_time).to.equal(completed.actual_start_time);
    });

    it('debe borrar ambas fechas al volver a No iniciada', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      const reverted = (await put(taskId, { status: 'Not-Started' })).body.data;

      expect(reverted).to.include({ status: 'Not-Started', actual_start_time: null, actual_end_time: null });
    });

    it('debe responder 409 al saltarse un estado, sin cambiar nada de la tarea', async () => {
      const taskId = await newTask();
      const originalName = await taskName(taskId);
      const res = await put(taskId, { status: 'Completed', name: 'Nombre que no debe aplicarse', description: 'tampoco' });

      expect(res.status).to.equal(409);
      expect(res.body.message).to.equal('Transición no permitida: Not-Started → Completed. Desde Not-Started solo se puede pasar a: In-Progress');
      const after = await get(taskId);
      expect(after).to.include({ status: 'Not-Started', name: originalName });
      expect(after.description).to.equal(null);
      expect(await historyCount(taskId)).to.equal(0);
    });

    it('debe responder 409 al pasar de Completada a No iniciada', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      await put(taskId, { status: 'Completed' });

      const res = await put(taskId, { status: 'Not-Started' });
      expect(res.status).to.equal(409);
      expect((await get(taskId)).status).to.equal('Completed');
    });

    it('no debe registrar historial ni notificar cuando el estado no cambia', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      enqueue.resetHistory();

      expect((await put(taskId, { status: 'In-Progress' })).status).to.equal(200);
      expect(await historyCount(taskId)).to.equal(1);
      expect(enqueue.called).to.equal(false);
    });

    it('no debe notificar cuando la transición es rechazada', async () => {
      const taskId = await newTask();
      enqueue.resetHistory();
      await put(taskId, { status: 'Completed' });
      expect(enqueue.called).to.equal(false);
    });

    it('debe seguir notificando el cambio de estado válido a los miembros', async () => {
      const taskId = await newTask();
      enqueue.resetHistory();
      await put(taskId, { status: 'In-Progress' });

      expect(enqueue.calledOnce).to.equal(true);
      expect(enqueue.firstCall.args[0]).to.deep.equal([member.email]);
    });

    it('debe aplicar el cambio de estado junto con el resto de campos en una sola petición', async () => {
      const taskId = await newTask();
      const res = await put(taskId, { status: 'In-Progress', description: 'Descripción nueva', priority: 'High' });

      expect(res.body.data).to.include({ status: 'In-Progress', description: 'Descripción nueva', priority: 'High' });
    });

    it('debe respetar la fecha real de inicio enviada por el cliente al iniciar', async () => {
      const taskId = await newTask();
      const res = await put(taskId, { status: 'In-Progress', actual_start_time: '2026-09-01T08:00:00.000Z' });
      expect(res.body.data.actual_start_time).to.equal('2026-09-01T08:00:00.000Z');
    });
  });

  describe('historial', () => {
    it('debe registrar cada cambio de estado y de asignación con quién lo hizo', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress', user_id: member.userId });
      const res = await request(app).get(`/api/tasks/${taskId}/history`).set(auth());

      expect(res.status).to.equal(200);
      expect(res.body.data).to.have.lengthOf(2);
      const actions = res.body.data.map((entry: any) => entry.action).sort();
      expect(actions).to.deep.equal(['assign', 'status']);
      expect(res.body.data.every((entry: any) => entry.actorId === testState.adminUserId && entry.undone === false)).to.equal(true);
    });

    it('debe guardar el valor anterior y el nuevo de cada cambio', async () => {
      const taskId = await newTask();
      await put(taskId, { user_id: member.userId });
      const entry = (await request(app).get(`/api/tasks/${taskId}/history`).set(auth())).body.data[0];

      expect(entry.action).to.equal('assign');
      expect(entry.previous).to.deep.equal({ user_id: null });
      expect(entry.current).to.deep.equal({ user_id: member.userId });
    });

    it('no debe registrar historial cuando la asignación no cambia', async () => {
      const taskId = await newTask();
      await put(taskId, { user_id: member.userId });
      await put(taskId, { user_id: member.userId });
      expect(await historyCount(taskId)).to.equal(1);
    });

    it('debe ordenar del más reciente al más antiguo y paginar', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      await put(taskId, { status: 'Completed' });
      await put(taskId, { user_id: member.userId });

      const page = await request(app).get(`/api/tasks/${taskId}/history?limit=2`).set(auth());
      expect(page.body.data.map((entry: any) => entry.action)).to.deep.equal(['assign', 'status']);
      expect(page.body.data[1].current.status).to.equal('Completed');
      expect(page.body.meta).to.deep.equal({ page: 1, limit: 2, total: 3, totalPages: 2 });

      const second = await request(app).get(`/api/tasks/${taskId}/history?limit=2&page=2`).set(auth());
      expect(second.body.data).to.have.lengthOf(1);
    });

    it('debe permitir leerlo a un rol con get_details_task y exigir autenticación', async () => {
      const taskId = await newTask();
      expect((await request(app).get(`/api/tasks/${taskId}/history`).set(auth(member.token))).status).to.equal(200);
      expect((await request(app).get(`/api/tasks/${taskId}/history`)).status).to.equal(401);
    });

    it('debe responder 404 para tareas inexistentes o ids inválidos', async () => {
      expect((await request(app).get('/api/tasks/99999999-9999-4999-8999-999999999999/history').set(auth())).status).to.equal(404);
      expect((await request(app).get('/api/tasks/abc/history').set(auth())).status).to.equal(404);
    });

    it('debe borrar el historial al eliminar la tarea', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      expect(await historyCount(taskId)).to.equal(1);

      await request(app).delete(`/api/tasks/${taskId}`).set(auth());
      expect(await historyCount(taskId)).to.equal(0);
    });
  });

  describe('deshacer', () => {
    it('debe deshacer un cambio de estado restaurando estado y fechas', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      const res = await undo(taskId);

      expect(res.status).to.equal(200);
      expect(res.body.message).to.equal('Cambio deshecho');
      expect(res.body.data.task).to.include({ status: 'Not-Started', actual_start_time: null, actual_end_time: null });
      expect(res.body.data.change).to.include({ action: 'status', undone: true });
    });

    it('debe deshacer varios cambios en orden inverso', async () => {
      const taskId = await newTask();
      const started = (await put(taskId, { status: 'In-Progress' })).body.data.actual_start_time;
      await put(taskId, { status: 'Completed' });

      const first = await undo(taskId);
      expect(first.body.data.task).to.include({ status: 'In-Progress', actual_start_time: started, actual_end_time: null });

      const second = await undo(taskId);
      expect(second.body.data.task).to.include({ status: 'Not-Started', actual_start_time: null });

      const third = await undo(taskId);
      expect(third.status).to.equal(404);
      expect(third.body.message).to.equal('No hay cambios para deshacer');
    });

    it('debe deshacer una asignación restaurando al responsable anterior', async () => {
      const taskId = await newTask();
      await put(taskId, { user_id: member.userId });
      await put(taskId, { user_id: testState.adminUserId });

      expect((await undo(taskId)).body.data.task.user_id).to.equal(member.userId);
      expect((await undo(taskId)).body.data.task.user_id).to.equal(null);
    });

    it('debe marcar el cambio como deshecho sin borrarlo del historial', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      await undo(taskId);

      const history = (await request(app).get(`/api/tasks/${taskId}/history`).set(auth())).body.data;
      expect(history).to.have.lengthOf(1);
      expect(history[0].undone).to.equal(true);
    });

    it('debe responder 404 cuando no hay nada que deshacer', async () => {
      const res = await undo(await newTask());
      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('No hay cambios para deshacer');
    });

    it('debe responder 409 si la tarea cambió fuera del flujo después de ese cambio', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });
      await db().getRepository(Tasks).update({ task_id: taskId }, { status: Status.Completed });

      const res = await undo(taskId);
      expect(res.status).to.equal(409);
      expect(res.body.message).to.include('cambió después');
      expect((await get(taskId)).status).to.equal('Completed');
    });

    it('debe exigir el permiso edit_task y un token válido', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress' });

      expect((await undo(taskId, member.token)).status).to.equal(403);
      expect((await request(app).post(`/api/tasks/${taskId}/undo`)).status).to.equal(401);
      expect((await get(taskId)).status).to.equal('In-Progress');
    });

    it('debe responder 404 para tareas inexistentes o ids inválidos', async () => {
      expect((await undo('99999999-9999-4999-8999-999999999999')).status).to.equal(404);
      expect((await undo('abc')).status).to.equal(404);
    });

    it('no debe notificar al deshacer un cambio', async () => {
      const taskId = await newTask();
      await put(taskId, { status: 'In-Progress', user_id: member.userId });
      enqueue.resetHistory();
      await undo(taskId);
      await undo(taskId);
      expect(enqueue.called).to.equal(false);
    });
  });

  describe('atomicidad y concurrencia de los comandos', () => {
    it('debe revertir el cambio si no se puede guardar su historial', async () => {
      const taskId = await newTask();
      const broken: Command<void> = {
        execute: async (manager) => {
          await manager.update(Tasks, { task_id: taskId }, { description: 'cambio que debe revertirse' });
          return { action: 'x'.repeat(40) as any, previous: {}, current: {}, result: undefined };
        }
      };

      let failed = false;
      try {
        await new CommandManager().run(taskId, null, broken);
      } catch {
        failed = true;
      }

      expect(failed).to.equal(true);
      expect((await get(taskId)).description).to.equal(null);
    });

    it('debe serializar los comandos de una misma tarea para no perder cambios', async () => {
      const taskId = await newTask();
      const append = (mark: string): Command<string> => ({
        execute: async (manager) => {
          const task = await lockTask(manager, taskId);
          await new Promise((resolve) => setTimeout(resolve, 120));
          await manager.update(Tasks, { task_id: taskId }, { description: `${task.description ?? ''}${mark}` });
          return { action: 'status', previous: {}, current: {}, result: mark };
        }
      });

      const manager = new CommandManager();
      await Promise.all([manager.run(taskId, null, append('a')), manager.run(taskId, null, append('b')), manager.run(taskId, null, append('c'))]);

      expect((await get(taskId)).description).to.have.lengthOf(3);
    });

    it('debe registrar una sola vez el mismo cambio de estado pedido a la vez', async () => {
      const taskId = await newTask();
      const manager = new CommandManager();
      await Promise.all(Array.from({ length: 4 }, () => manager.run(taskId, null, new ChangeStatusCommand(taskId, Status.InProgress))));

      expect(await historyCount(taskId)).to.equal(1);
      expect((await get(taskId)).status).to.equal('In-Progress');
    });

    it('debe responder 404 al ejecutar un comando sobre una tarea que no existe', async () => {
      let statusCode = 0;
      try {
        await new CommandManager().run('99999999-9999-4999-8999-999999999999', null, new ChangeStatusCommand('99999999-9999-4999-8999-999999999999', Status.InProgress));
      } catch (error: any) {
        statusCode = error.statusCode;
      }
      expect(statusCode).to.equal(404);
    });
  });
});
