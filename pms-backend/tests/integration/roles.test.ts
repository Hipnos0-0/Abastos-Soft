// tests/integration/roles.test.ts
import request from 'supertest';
import { expect } from 'chai';
import { app, adminToken, createRoleAndUser } from '../helpers/api';

describe('Pruebas de integración: roles (/api/roles)', () => {
  let token: string;
  const createdRoles: string[] = [];

  const auth = (value: string) => ({ Authorization: `Bearer ${value}` });
  const createRole = async (body: object) => {
    const res = await request(app).post('/api/roles').set(auth(token)).send(body);
    if (res.status === 201) createdRoles.push(res.body.data.role_id);
    return res;
  };

  before(async () => {
    token = await adminToken();
  });

  after(async () => {
    for (const id of createdRoles) await request(app).delete(`/api/roles/${id}`).set(auth(token));
  });

  it('debe crear un rol con permisos válidos', async () => {
    const res = await createRole({ name: 'Gestor', description: 'Gestiona proyectos', rights: 'add_project,edit_project' });

    expect(res.status).to.equal(201);
    expect(res.body.data).to.include({ name: 'Gestor', rights: 'add_project,edit_project' });
  });

  it('debe responder 409 con un nombre de rol repetido', async () => {
    expect((await createRole({ name: 'Gestor', description: 'Duplicado', rights: 'add_project' })).status).to.equal(409);
  });

  it('debe responder 400 con permisos que no existen', async () => {
    const res = await createRole({ name: 'Inválido', description: 'Permisos falsos', rights: 'add_project,volar' });
    expect(res.status).to.equal(400);
    expect(JSON.stringify(res.body.errors)).to.include('Permisos');
  });

  it('debe responder 400 sin nombre o con descripción de más de 200 caracteres', async () => {
    expect((await createRole({ description: 'Sin nombre', rights: 'add_project' })).status).to.equal(400);
    expect((await createRole({ name: 'Larga', description: 'x'.repeat(201), rights: 'add_project' })).status).to.equal(400);
  });

  it('debe listar con paginación y filtrar solo por nombre', async () => {
    const all = await request(app).get('/api/roles?limit=1').set(auth(token));
    expect(all.body.data).to.have.lengthOf(1);
    expect(all.body.meta.total).to.be.at.least(2);

    const byName = await request(app).get('/api/roles?name=Gestor').set(auth(token));
    expect(byName.body.data).to.have.lengthOf(1);
    expect(byName.body.data[0].name).to.equal('Gestor');

    const ignored = await request(app).get('/api/roles?rights=inexistente').set(auth(token));
    expect(ignored.body.meta.total).to.equal(all.body.meta.total);
  });

  it('debe devolver el detalle, y 404 si no existe o el id no es UUID', async () => {
    const id = createdRoles[0];
    expect((await request(app).get(`/api/roles/${id}`).set(auth(token))).status).to.equal(200);
    expect((await request(app).get('/api/roles/99999999-9999-4999-8999-999999999999').set(auth(token))).status).to.equal(404);
    expect((await request(app).get('/api/roles/abc').set(auth(token))).status).to.equal(404);
  });

  it('debe actualizar un rol', async () => {
    const res = await request(app).put(`/api/roles/${createdRoles[0]}`).set(auth(token))
      .send({ name: 'Gestor', description: 'Descripción nueva', rights: 'add_project' });
    expect(res.status).to.equal(200);
    expect(res.body.data.description).to.equal('Descripción nueva');
  });

  it('debe eliminar un rol y responder 404 después', async () => {
    const created = await createRole({ name: 'Temporal', description: 'Se borra', rights: 'add_project' });
    const id = created.body.data.role_id;

    expect((await request(app).delete(`/api/roles/${id}`).set(auth(token))).status).to.equal(200);
    expect((await request(app).delete(`/api/roles/${id}`).set(auth(token))).status).to.equal(404);
  });

  it('debe aplicar al usuario los permisos de todos sus roles', async () => {
    const reader = await createRoleAndUser(token, 'multirol', 'get_all_projects');
    const second = await createRole({ name: 'Segundo rol', description: 'Suma permisos', rights: 'get_all_tasks' });
    createdRoles.push(reader.roleId);

    await request(app).put(`/api/users/${reader.userId}`).set(auth(token)).send({
      fullname: 'Usuario multirol', username: 'multirol', email: reader.email, password: 'Prueba123!',
      role_ids: [reader.roleId, second.body.data.role_id, 'valor-que-no-es-uuid']
    });

    expect((await request(app).get('/api/projects').set(auth(reader.token))).status).to.equal(200);
    expect((await request(app).get('/api/tasks').set(auth(reader.token))).status).to.equal(200);
    expect((await request(app).get('/api/comments').set(auth(reader.token))).status).to.equal(403);

    await request(app).delete(`/api/users/${reader.userId}`).set(auth(token));
  });

  it('debe responder 403 a un rol sin permisos de roles', async () => {
    const reader = await createRoleAndUser(token, 'sinroles', 'get_all_projects');
    createdRoles.push(reader.roleId);

    expect((await request(app).post('/api/roles').set(auth(reader.token))
      .send({ name: 'Escalada', description: 'x', rights: 'delete_user' })).status).to.equal(403);

    await request(app).delete(`/api/users/${reader.userId}`).set(auth(token));
  });
});
