// tests/integration/tasks_comments.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { testState } from '../helpers/state';
import { NotificationUtil } from '../../src/utils/notification_util';

describe('Pruebas de integración: tareas y comentarios', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let enqueue: sinon.SinonStub;

  const auth = (value: string) => ({ Authorization: `Bearer ${value}` });
  const createTask = (body: object, as = token) => request(app).post('/api/tasks').set(auth(as)).send(body);
  const updateTask = (id: string, body: object) =>
    request(app).put(`/api/tasks/${id}`).set(auth(token)).send({ name: 'Tarea base', project_id: projectId, ...body });

  before(async () => {
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembro', 'get_all_tasks');
    const project = await request(app).post('/api/projects').set(auth(token))
      .send({ name: 'Proyecto Tareas', user_ids: [member.userId] });
    projectId = project.body.data.project_id;
  });

  beforeEach(() => {
    enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async () => {
    await request(app).delete(`/api/projects/${projectId}`).set(auth(token));
    await request(app).delete(`/api/users/${member.userId}`).set(auth(token));
    await request(app).delete(`/api/roles/${member.roleId}`).set(auth(token));
  });

  describe('tareas: creación', () => {
    it('debe crear una tarea con prioridad y estado por defecto', async () => {
      const res = await createTask({ name: 'Tarea base', project_id: projectId });

      expect(res.status).to.equal(201);
      expect(res.body.data).to.include({ name: 'Tarea base', project_id: projectId, priority: 'Medium', status: 'Not-Started' });
      expect(res.body.data.user_id).to.equal(null);
    });

    it('debe notificar a los miembros del proyecto excepto a quien creó la tarea', async () => {
      await createTask({ name: 'Tarea notificada', project_id: projectId });

      expect(enqueue.calledOnce).to.equal(true);
      const [recipients, subject] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal([member.email]);
      expect(subject).to.equal('Nueva tarea creada: Tarea notificada');
    });

    it('debe responder 409 con un nombre de tarea repetido y no notificar', async () => {
      const res = await createTask({ name: 'Tarea base', project_id: projectId });
      expect(res.status).to.equal(409);
      expect(enqueue.called).to.equal(false);
    });

    it('debe responder 404 cuando el proyecto no existe', async () => {
      const res = await createTask({ name: 'Tarea sin proyecto', project_id: '99999999-9999-4999-8999-999999999999' });
      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('Proyecto no encontrado');
    });

    it('debe responder 404 cuando el usuario asignado no existe', async () => {
      const res = await createTask({ name: 'Tarea sin usuario', project_id: projectId, user_id: '99999999-9999-4999-8999-999999999999' });
      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('Usuario asignado no encontrado');
    });

    it('debe validar los campos de entrada', async () => {
      expect((await createTask({ name: 'ab', project_id: projectId })).status).to.equal(400);
      expect((await createTask({ name: 'Sin proyecto' })).status).to.equal(400);
      expect((await createTask({ name: 'Prioridad mala', project_id: projectId, priority: 'Urgente' })).status).to.equal(400);
      expect((await createTask({ name: 'Estado malo', project_id: projectId, status: 'Hecho' })).status).to.equal(400);
      expect((await createTask({
        name: 'Fechas malas', project_id: projectId,
        estimated_start_time: '2026-12-01T00:00:00Z', estimated_end_time: '2026-11-01T00:00:00Z'
      })).status).to.equal(400);
    });

    it('debe exigir el permiso add_task', async () => {
      expect((await createTask({ name: 'Sin permiso', project_id: projectId }, member.token)).status).to.equal(403);
    });
  });

  describe('tareas: consulta', () => {
    before(async () => {
      await createTask({ name: 'Filtro alta', project_id: projectId, priority: 'High', user_id: member.userId });
      await createTask({ name: 'Filtro baja', project_id: projectId, priority: 'Low' });
    });

    it('debe filtrar por proyecto, prioridad, usuario y estado', async () => {
      const byPriority = await request(app).get(`/api/tasks?project_id=${projectId}&priority=High`).set(auth(token));
      expect(byPriority.body.data).to.have.lengthOf(1);
      expect(byPriority.body.data[0].name).to.equal('Filtro alta');

      const byUser = await request(app).get(`/api/tasks?user_id=${member.userId}`).set(auth(token));
      expect(byUser.body.data.every((task: any) => task.user_id === member.userId)).to.equal(true);

      const byStatus = await request(app).get(`/api/tasks?project_id=${projectId}&status=Completed`).set(auth(token));
      expect(byStatus.body.data).to.have.lengthOf(0);
    });

    it('debe paginar el listado', async () => {
      const res = await request(app).get(`/api/tasks?project_id=${projectId}&limit=2`).set(auth(token));
      expect(res.body.data).to.have.lengthOf(2);
      expect(res.body.meta.total).to.be.at.least(4);
    });

    it('debe responder 400 con filtros inválidos', async () => {
      expect((await request(app).get('/api/tasks?status=Foo').set(auth(token))).status).to.equal(400);
      expect((await request(app).get('/api/tasks?priority=Foo').set(auth(token))).status).to.equal(400);
      expect((await request(app).get('/api/tasks?project_id=abc').set(auth(token))).status).to.equal(400);
    });

    it('debe permitir leer a un rol con get_all_tasks', async () => {
      expect((await request(app).get('/api/tasks').set(auth(member.token))).status).to.equal(200);
    });
  });

  describe('tareas: actualización y notificaciones', () => {
    let taskId: string;

    before(async () => {
      const res = await createTask({ name: 'Tarea cambiante', project_id: projectId });
      taskId = res.body.data.task_id;
    });

    it('debe notificar a los miembros cuando cambia el estado', async () => {
      const res = await updateTask(taskId, { name: 'Tarea cambiante', status: 'In-Progress' });

      expect(res.status).to.equal(200);
      expect(enqueue.calledOnce).to.equal(true);
      const [recipients, subject, html] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal([member.email]);
      expect(subject).to.equal('Estado actualizado: Tarea cambiante');
      expect(html).to.include('No iniciada').and.to.include('En progreso');
    });

    it('no debe notificar cuando el estado no cambia', async () => {
      await updateTask(taskId, { name: 'Tarea cambiante', status: 'In-Progress' });
      expect(enqueue.called).to.equal(false);
    });

    it('no debe notificar cuando el cuerpo no incluye estado', async () => {
      await updateTask(taskId, { name: 'Tarea cambiante', description: 'solo descripción' });
      expect(enqueue.called).to.equal(false);
    });

    it('debe notificar solo al usuario asignado cuando cambia el responsable', async () => {
      const res = await updateTask(taskId, { name: 'Tarea cambiante', user_id: member.userId });

      expect(res.status).to.equal(200);
      expect(enqueue.calledOnce).to.equal(true);
      expect(enqueue.firstCall.args[0]).to.deep.equal([member.email]);
      expect(enqueue.firstCall.args[1]).to.equal('Te asignaron la tarea: Tarea cambiante');
    });

    it('no debe notificar al reasignar al mismo usuario ni al quitar el responsable', async () => {
      await updateTask(taskId, { name: 'Tarea cambiante', user_id: member.userId });
      await updateTask(taskId, { name: 'Tarea cambiante', user_id: null });
      expect(enqueue.called).to.equal(false);
    });

    it('debe responder 404 al actualizar una tarea inexistente', async () => {
      const res = await request(app).put('/api/tasks/99999999-9999-4999-8999-999999999999').set(auth(token))
        .send({ name: 'Inexistente', project_id: projectId });
      expect(res.status).to.equal(404);
    });

    it('debe seguir respondiendo 200 aunque falle la cola de correos', async () => {
      enqueue.rejects(new Error('Redis caído'));
      const consoleError = sinon.stub(console, 'error');

      const res = await updateTask(taskId, { name: 'Tarea cambiante', status: 'Completed' });

      expect(res.status).to.equal(200);
      expect(res.body.data.status).to.equal('Completed');
      expect(consoleError.called).to.equal(true);
    });
  });

  describe('comentarios', () => {
    let taskId: string;
    let commentId: string;

    before(async () => {
      taskId = (await createTask({ name: 'Tarea comentada', project_id: projectId })).body.data.task_id;
    });

    it('debe crear un comentario usando como autor al usuario del token', async () => {
      const res = await request(app).post('/api/comments').set(auth(token))
        .send({ comment: 'Primer comentario', task_id: taskId, user_id: member.userId });

      expect(res.status).to.equal(201);
      expect(res.body.data.user_id).to.equal(testState.adminUserId);
      commentId = res.body.data.comment_id;
    });

    it('debe notificar a los miembros excepto al autor del comentario', async () => {
      await request(app).post('/api/comments').set(auth(token)).send({ comment: 'Segundo <b>comentario</b>', task_id: taskId });

      expect(enqueue.calledOnce).to.equal(true);
      const [recipients, subject, html] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal([member.email]);
      expect(subject).to.equal('Nuevo comentario en: Tarea comentada');
      expect(html).to.include('Segundo &lt;b&gt;comentario&lt;/b&gt;');
    });

    it('debe responder 404 cuando la tarea no existe', async () => {
      const res = await request(app).post('/api/comments').set(auth(token))
        .send({ comment: 'Huérfano', task_id: '99999999-9999-4999-8999-999999999999' });
      expect(res.status).to.equal(404);
      expect(enqueue.called).to.equal(false);
    });

    it('debe validar el comentario y el task_id', async () => {
      expect((await request(app).post('/api/comments').set(auth(token)).send({ comment: '   ', task_id: taskId })).status).to.equal(400);
      expect((await request(app).post('/api/comments').set(auth(token)).send({ comment: 'Hola', task_id: 'abc' })).status).to.equal(400);
    });

    it('debe listar por tarea con paginación', async () => {
      const res = await request(app).get(`/api/comments?task_id=${taskId}&limit=1`).set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.data).to.have.lengthOf(1);
      expect(res.body.meta.total).to.equal(2);
      expect((await request(app).get('/api/comments?task_id=abc').set(auth(token))).status).to.equal(400);
    });

    it('debe permitir editar solo el texto y los archivos de soporte', async () => {
      const res = await request(app).put(`/api/comments/${commentId}`).set(auth(token))
        .send({ comment: 'Comentario editado', task_id: '99999999-9999-4999-8999-999999999999', user_id: member.userId });

      expect(res.status).to.equal(200);
      expect(res.body.data.comment).to.equal('Comentario editado');
      expect(res.body.data.task_id).to.equal(taskId);
      expect(res.body.data.user_id).to.equal(testState.adminUserId);
    });

    it('debe exigir el permiso add_comment', async () => {
      const res = await request(app).post('/api/comments').set(auth(member.token)).send({ comment: 'Sin permiso', task_id: taskId });
      expect(res.status).to.equal(403);
    });

    it('debe eliminar un comentario', async () => {
      expect((await request(app).delete(`/api/comments/${commentId}`).set(auth(token))).status).to.equal(200);
      expect((await request(app).get(`/api/comments/${commentId}`).set(auth(token))).status).to.equal(404);
    });
  });

  describe('borrado en cascada', () => {
    it('debe eliminar las tareas y los comentarios al borrar el proyecto', async () => {
      const project = await request(app).post('/api/projects').set(auth(token)).send({ name: 'Proyecto Cascada' });
      const cascadeProject = project.body.data.project_id;
      const task = await createTask({ name: 'Tarea cascada', project_id: cascadeProject });
      const comment = await request(app).post('/api/comments').set(auth(token))
        .send({ comment: 'Comentario cascada', task_id: task.body.data.task_id });

      expect((await request(app).delete(`/api/projects/${cascadeProject}`).set(auth(token))).status).to.equal(200);

      expect((await request(app).get(`/api/tasks/${task.body.data.task_id}`).set(auth(token))).status).to.equal(404);
      expect((await request(app).get(`/api/comments/${comment.body.data.comment_id}`).set(auth(token))).status).to.equal(404);
    });

    it('debe dejar user_id en NULL en las tareas cuando se elimina el usuario asignado', async () => {
      const temp = await createRoleAndUser(token, 'temporal', '');
      const task = await createTask({ name: 'Tarea con usuario', project_id: projectId, user_id: temp.userId });

      await request(app).delete(`/api/users/${temp.userId}`).set(auth(token));
      await request(app).delete(`/api/roles/${temp.roleId}`).set(auth(token));

      const res = await request(app).get(`/api/tasks/${task.body.data.task_id}`).set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.data.user_id).to.equal(null);
    });
  });
});
