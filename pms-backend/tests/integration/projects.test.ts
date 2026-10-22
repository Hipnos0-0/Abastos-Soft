// tests/integration/projects.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { testState } from '../helpers/state';
import { NotificationUtil } from '../../src/utils/notification_util';

describe('Pruebas de integración: proyectos (/api/projects)', () => {
  let token: string;
  const createdProjects: string[] = [];
  const cleanup: Array<() => Promise<unknown>> = [];

  const auth = (value: string) => ({ Authorization: `Bearer ${value}` });
  const createProject = async (name: string, extra: object = {}) => {
    const res = await request(app).post('/api/projects').set(auth(token)).send({ name, ...extra });
    if (res.status === 201) createdProjects.push(res.body.data.project_id);
    return res;
  };

  before(async () => {
    token = await adminToken();
  });

  beforeEach(() => {
    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async () => {
    for (const id of createdProjects) await request(app).delete(`/api/projects/${id}`).set(auth(token));
    for (const task of cleanup.reverse()) await task();
  });

  describe('creación', () => {
    it('debe crear un proyecto y dejar al creador como miembro', async () => {
      const res = await createProject('Proyecto Alfa', {
        description: 'Descripción de prueba',
        start_time: '2026-11-01T00:00:00Z',
        end_time: '2026-12-31T00:00:00Z'
      });

      expect(res.status).to.equal(201);
      expect(res.body.status).to.equal('success');
      expect(res.body.data).to.include({ name: 'Proyecto Alfa' });
      expect(res.body.data.user_ids).to.include(testState.adminUserId);
    });

    it('debe responder 409 cuando el nombre ya existe', async () => {
      const res = await createProject('Proyecto Alfa');
      expect(res.status).to.equal(409);
    });

    it('debe responder 400 con un nombre demasiado corto', async () => {
      expect((await createProject('ab')).status).to.equal(400);
    });

    it('debe responder 400 con un nombre de más de 30 caracteres', async () => {
      expect((await createProject('x'.repeat(31))).status).to.equal(400);
    });

    it('debe responder 400 cuando la fecha de fin es anterior a la de inicio', async () => {
      const res = await createProject('Proyecto Fechas', { start_time: '2026-12-01T00:00:00Z', end_time: '2026-11-01T00:00:00Z' });
      expect(res.status).to.equal(400);
      expect(JSON.stringify(res.body.errors)).to.include('posterior');
    });

    it('debe responder 400 con una fecha que no es ISO8601', async () => {
      expect((await createProject('Proyecto Fecha Mala', { start_time: 'ayer' })).status).to.equal(400);
    });

    it('debe responder 400 cuando user_ids contiene un valor que no es UUID', async () => {
      expect((await createProject('Proyecto Miembros', { user_ids: ['no-uuid'] })).status).to.equal(400);
    });

    it('debe ignorar campos que el cliente no debe controlar', async () => {
      const forced = '88888888-8888-4888-8888-888888888888';
      const res = await createProject('Proyecto Forzado', { project_id: forced, created_at: '2000-01-01T00:00:00Z' });

      expect(res.status).to.equal(201);
      expect(res.body.data.project_id).to.not.equal(forced);
      expect(res.body.data.created_at).to.not.include('2000-01-01');
    });
  });

  describe('consulta', () => {
    before(async () => {
      await createProject('Consulta Uno');
      await createProject('Consulta Dos');
      await createProject('Consulta Tres');
    });

    it('debe paginar el listado con meta', async () => {
      const first = await request(app).get('/api/projects?page=1&limit=2').set(auth(token));
      const second = await request(app).get('/api/projects?page=2&limit=2').set(auth(token));

      expect(first.status).to.equal(200);
      expect(first.body.data).to.have.lengthOf(2);
      expect(first.body.meta).to.include({ page: 1, limit: 2 });
      expect(first.body.meta.totalPages).to.equal(Math.ceil(first.body.meta.total / 2));
      expect(second.body.data[0].project_id).to.not.equal(first.body.data[0].project_id);
    });

    it('debe ordenar del más reciente al más antiguo', async () => {
      const res = await request(app).get('/api/projects?limit=100').set(auth(token));
      const dates = res.body.data.map((project: any) => new Date(project.created_at).getTime());
      expect(dates).to.deep.equal([...dates].sort((a, b) => b - a));
    });

    it('debe buscar por nombre sin distinguir mayúsculas', async () => {
      const res = await request(app).get('/api/projects?search=consulta').set(auth(token));
      expect(res.body.data).to.have.lengthOf(3);
      expect(res.body.meta.total).to.equal(3);
    });

    it('debe tratar el texto de búsqueda como dato, no como SQL', async () => {
      const res = await request(app).get('/api/projects?search=' + encodeURIComponent("'; DROP TABLE projects;--")).set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.data).to.have.lengthOf(0);
      expect((await request(app).get('/api/projects').set(auth(token))).body.meta.total).to.be.at.least(3);
    });

    it('debe corregir parámetros de paginación inválidos en lugar de fallar', async () => {
      const res = await request(app).get('/api/projects?page=-5&limit=abc').set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.meta).to.include({ page: 1, limit: 20 });
    });

    it('debe devolver el detalle de un proyecto', async () => {
      const list = await request(app).get('/api/projects?search=' + encodeURIComponent('Consulta Uno')).set(auth(token));
      const res = await request(app).get(`/api/projects/${list.body.data[0].project_id}`).set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.data.name).to.equal('Consulta Uno');
    });

    it('debe responder 404 para un id inexistente o mal formado', async () => {
      expect((await request(app).get('/api/projects/99999999-9999-4999-8999-999999999999').set(auth(token))).status).to.equal(404);
      expect((await request(app).get('/api/projects/abc').set(auth(token))).status).to.equal(404);
    });
  });

  describe('actualización y borrado', () => {
    it('debe actualizar y no permitir cambiar la clave primaria', async () => {
      const created = await createProject('Proyecto Editable');
      const id = created.body.data.project_id;

      const res = await request(app).put(`/api/projects/${id}`).set(auth(token))
        .send({ name: 'Proyecto Editado', description: 'Nueva descripción', project_id: '77777777-7777-4777-8777-777777777777' });

      expect(res.status).to.equal(200);
      expect(res.body.data).to.include({ project_id: id, name: 'Proyecto Editado', description: 'Nueva descripción' });
    });

    it('debe responder 404 al actualizar un proyecto inexistente', async () => {
      const res = await request(app).put('/api/projects/99999999-9999-4999-8999-999999999999').set(auth(token)).send({ name: 'Nada Nuevo' });
      expect(res.status).to.equal(404);
    });

    it('debe eliminar un proyecto y devolver 404 después', async () => {
      const created = await createProject('Proyecto Borrable');
      const id = created.body.data.project_id;

      expect((await request(app).delete(`/api/projects/${id}`).set(auth(token))).status).to.equal(200);
      expect((await request(app).get(`/api/projects/${id}`).set(auth(token))).status).to.equal(404);
      expect((await request(app).delete(`/api/projects/${id}`).set(auth(token))).status).to.equal(404);
    });
  });

  describe('transacción atómica (/api/projects/transaccion-atomica)', () => {
    const countTasks = async () => (await request(app).get('/api/tasks?limit=1').set(auth(token))).body.meta.total as number;

    it('debe crear el proyecto junto con su tarea inicial', async () => {
      const res = await request(app).post('/api/projects/transaccion-atomica').set(auth(token)).send({ name: 'Proyecto Atómico' });
      expect(res.status).to.equal(201);
      createdProjects.push(res.body.data.project_id);

      const tasks = await request(app).get(`/api/tasks?project_id=${res.body.data.project_id}`).set(auth(token));
      expect(tasks.body.data).to.have.lengthOf(1);
      expect(tasks.body.data[0]).to.include({ status: 'Not-Started', priority: 'Medium', user_id: testState.adminUserId });
      expect(tasks.body.data[0].name).to.match(/^Tarea inicial /);
    });

    it('no debe dejar tareas huérfanas cuando falla la creación', async () => {
      const before = await countTasks();
      const res = await request(app).post('/api/projects/transaccion-atomica').set(auth(token)).send({ name: 'Proyecto Atómico' });

      expect(res.status).to.equal(409);
      expect(await countTasks()).to.equal(before);
    });

    it('debe responder 400 con datos inválidos sin crear nada', async () => {
      const before = await countTasks();
      expect((await request(app).post('/api/projects/transaccion-atomica').set(auth(token)).send({ name: 'x' })).status).to.equal(400);
      expect(await countTasks()).to.equal(before);
    });

    it('debe exigir los permisos de crear proyecto y crear tarea', async () => {
      const onlyProjects = await createRoleAndUser(token, 'soloproyectos', 'add_project');
      cleanup.push(() => request(app).delete(`/api/users/${onlyProjects.userId}`).set(auth(token)));
      cleanup.push(() => request(app).delete(`/api/roles/${onlyProjects.roleId}`).set(auth(token)));

      const res = await request(app).post('/api/projects/transaccion-atomica').set(auth(onlyProjects.token)).send({ name: 'Sin Permiso' });
      expect(res.status).to.equal(403);
    });
  });

  describe('permisos', () => {
    it('debe permitir leer pero no crear ni borrar a un rol de solo lectura', async () => {
      const reader = await createRoleAndUser(token, 'lectorproy', 'get_all_projects,get_details_project');
      cleanup.push(() => request(app).delete(`/api/users/${reader.userId}`).set(auth(token)));
      cleanup.push(() => request(app).delete(`/api/roles/${reader.roleId}`).set(auth(token)));

      const list = await request(app).get('/api/projects').set(auth(reader.token));
      expect(list.status).to.equal(200);
      expect((await request(app).get(`/api/projects/${list.body.data[0].project_id}`).set(auth(reader.token))).status).to.equal(200);
      expect((await request(app).post('/api/projects').set(auth(reader.token)).send({ name: 'No Permitido' })).status).to.equal(403);
      expect((await request(app).delete(`/api/projects/${list.body.data[0].project_id}`).set(auth(reader.token))).status).to.equal(403);
    });

    it('debe responder 401 sin token en todas las rutas', async () => {
      expect((await request(app).get('/api/projects')).status).to.equal(401);
      expect((await request(app).post('/api/projects').send({ name: 'Anónimo' })).status).to.equal(401);
    });
  });
});
