// tests/integration/create_task_flow.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { NotificationUtil } from '../../src/utils/notification_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Tasks } from '../../src/components/tasks/tasks_entity';

describe('Pruebas de integración: crear tarea por casos de uso', () => {
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let enqueue: sinon.SinonStub;
  let counter = 0;

  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const create = (body: object = {}) => request(app).post('/api/tasks').set(auth()).send({ name: `Caso uso ${++counter}`, project_id: projectId, ...body });

  before(async () => {
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembrocu', 'get_details_task');
    projectId = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Casos Uso', user_ids: [member.userId] })).body.data.project_id;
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

  it('debe responder 201 con la misma forma que el resto de la API', async () => {
    const res = await create({ description: 'Detalle', priority: 'High', estimated_start_time: '2030-01-01T00:00:00.000Z', estimated_end_time: '2030-02-01T00:00:00.000Z' });

    expect(res.status).to.equal(201);
    expect(res.body).to.include({ statusCode: 201, status: 'success' });
    expect(res.body.data).to.have.all.keys([
      'task_id', 'name', 'description', 'project_id', 'user_id', 'estimated_start_time', 'estimated_end_time',
      'actual_start_time', 'actual_end_time', 'priority', 'status', 'created_at', 'updated_at', 'attachments'
    ]);
    expect(res.body.data).to.include({ description: 'Detalle', priority: 'High', status: 'Not-Started', project_id: projectId, user_id: null });
    expect(res.body.data.attachments).to.deep.equal([]);
    expect(res.body.data.estimated_start_time).to.include('2030-01-01');
  });

  it('debe devolver lo mismo que el detalle de la tarea recién creada', async () => {
    const created = (await create()).body.data;
    const detail = (await request(app).get(`/api/tasks/${created.task_id}`).set(auth())).body.data;
    expect(created).to.deep.equal(detail);
  });

  it('debe usar prioridad Medium y descripción nula por defecto', async () => {
    const task = (await create()).body.data;
    expect(task).to.include({ priority: 'Medium', description: null });
  });

  it('debe asignar al responsable indicado', async () => {
    const res = await create({ user_id: member.userId });
    expect(res.status).to.equal(201);
    expect(res.body.data.user_id).to.equal(member.userId);
  });

  it('debe ignorar las fechas reales y recortar el nombre', async () => {
    const res = await create({ name: '  Con espacios  ', actual_start_time: '2020-01-01T00:00:00.000Z', actual_end_time: 'basura' });

    expect(res.status).to.equal(201);
    expect(res.body.data).to.include({ name: 'Con espacios', actual_start_time: null, actual_end_time: null });
  });

  it('debe ignorar campos que el cliente no puede fijar', async () => {
    const res = await create({ task_id: '99999999-9999-4999-8999-999999999999', supported_files: '[{"x":1}]', created_at: '2000-01-01' });

    expect(res.status).to.equal(201);
    expect(res.body.data.task_id).to.not.equal('99999999-9999-4999-8999-999999999999');
    expect(res.body.data.attachments).to.deep.equal([]);
    const row = await new DatabaseUtil().getRepository(Tasks).findOneByOrFail({ task_id: res.body.data.task_id });
    expect(row.supported_files).to.equal(null);
  });

  it('debe notificar a los miembros una sola vez', async () => {
    const res = await create();

    expect(res.status).to.equal(201);
    expect(enqueue.calledOnce).to.equal(true);
    expect(enqueue.firstCall.args[0]).to.deep.equal([member.email]);
  });

  it('debe responder 400 con un estado inicial distinto, sin crear ni notificar', async () => {
    const name = `Estado inválido ${++counter}`;
    const res = await create({ name, status: 'In-Progress' });

    expect(res.status).to.equal(400);
    expect(res.body.message).to.equal('Una tarea nueva debe iniciar en Not-Started');
    expect(await new DatabaseUtil().getRepository(Tasks).countBy({ name })).to.equal(0);
    expect(enqueue.called).to.equal(false);
  });

  it('debe responder 404 si el proyecto o el usuario no existen, sin crear ni notificar', async () => {
    const project = await create({ project_id: '99999999-9999-4999-8999-999999999999' });
    const user = await create({ user_id: '99999999-9999-4999-8999-999999999999' });

    expect(project.status).to.equal(404);
    expect(project.body.message).to.equal('Proyecto no encontrado');
    expect(user.status).to.equal(404);
    expect(user.body.message).to.equal('Usuario asignado no encontrado');
    expect(enqueue.called).to.equal(false);
  });

  it('debe responder 409 con un nombre repetido, sin notificar', async () => {
    const first = await create();
    enqueue.resetHistory();
    const res = await create({ name: first.body.data.name });

    expect(res.status).to.equal(409);
    expect(res.body.message).to.equal('Ya existe una tarea con ese nombre');
    expect(enqueue.called).to.equal(false);
  });

  it('debe seguir validando en las rutas: 400 con datos inválidos', async () => {
    const res = await create({ name: 'ab' });
    expect(res.status).to.equal(400);
    expect(res.body.errors).to.be.an('array');
  });

  it('debe seguir exigiendo autenticación y permiso', async () => {
    expect((await request(app).post('/api/tasks').send({ name: 'Sin token', project_id: projectId })).status).to.equal(401);
    expect((await request(app).post('/api/tasks').set(auth(member.token)).send({ name: 'Sin permiso', project_id: projectId })).status).to.equal(403);
  });

  it('debe crear la tarea aunque falle el encolado de correos', async () => {
    enqueue.rejects(new Error('Redis caído'));
    const res = await create();
    expect(res.status).to.equal(201);
  });
});
