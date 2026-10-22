// tests/integration/auth.test.ts
import request from 'supertest';
import { expect } from 'chai';
import * as jwt from 'jsonwebtoken';
import { app, adminToken, createRoleAndUser, login } from '../helpers/api';
import { SERVER_CONST } from '../../src/utils/common';
import { TEST_ADMIN, testState } from '../helpers/state';

describe('Pruebas de integración: autenticación y usuarios (/api/users)', () => {
  let token: string;
  const cleanup: Array<() => Promise<unknown>> = [];

  before(async () => {
    token = await adminToken();
  });

  after(async () => {
    for (const task of cleanup.reverse()) await task();
  });

  const auth = (value: string) => ({ Authorization: `Bearer ${value}` });

  describe('login', () => {
    it('debe autenticar con credenciales válidas y devolver ambos tokens', async () => {
      const res = await request(app).post('/api/users/login').send({ email: TEST_ADMIN.email, password: TEST_ADMIN.password });

      expect(res.status).to.equal(200);
      expect(res.body.status).to.equal('success');
      expect(res.body.data).to.have.property('accessToken').that.is.a('string');
      expect(res.body.data).to.have.property('refreshToken').that.is.a('string');
    });

    it('debe incluir user_id, email y username en el token', async () => {
      const decoded = jwt.verify(token, SERVER_CONST.JWTSECRET) as any;
      expect(decoded).to.include({ user_id: testState.adminUserId, email: TEST_ADMIN.email, username: TEST_ADMIN.username });
    });

    it('debe responder 400 con contraseña incorrecta', async () => {
      const res = await request(app).post('/api/users/login').send({ email: TEST_ADMIN.email, password: 'Incorrecta1!' });

      expect(res.status).to.equal(400);
      expect(res.body).to.include({ status: 'error', message: 'Contraseña incorrecta' });
    });

    it('debe responder 400 cuando falta el correo, sin autenticar contra otro usuario', async () => {
      const res = await request(app).post('/api/users/login').send({ password: TEST_ADMIN.password });
      expect(res.status).to.equal(400);
      expect(res.body).to.not.have.nested.property('data.accessToken');
    });

    it('debe responder 400 cuando el correo no es un texto', async () => {
      const res = await request(app).post('/api/users/login').send({ email: { $ne: null }, password: TEST_ADMIN.password });
      expect(res.status).to.equal(400);
    });

    it('debe responder 400 cuando falta la contraseña', async () => {
      const res = await request(app).post('/api/users/login').send({ email: TEST_ADMIN.email });
      expect(res.status).to.equal(400);
    });

    it('debe responder 404 cuando el correo no está registrado', async () => {
      const res = await request(app).post('/api/users/login').send({ email: 'nadie@test.local', password: 'Admin123!' });

      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('Correo electrónico no encontrado');
    });
  });

  describe('acceso protegido', () => {
    it('debe responder 401 sin encabezado Authorization', async () => {
      const res = await request(app).get('/api/users');
      expect(res.status).to.equal(401);
      expect(res.body.status).to.equal('error');
    });

    it('debe responder 401 con un token inválido', async () => {
      const res = await request(app).get('/api/users').set(auth('token.invalido.aqui'));
      expect(res.status).to.equal(401);
    });

    it('no debe aceptar como sesión un token de recuperación de contraseña', async () => {
      const resetToken = jwt.sign({ email: TEST_ADMIN.email }, SERVER_CONST.JWTSECRET, { expiresIn: '1h' });
      const res = await request(app).get('/api/users').set(auth(resetToken));
      expect(res.status).to.equal(401);
    });

    it('debe responder 403 cuando el rol no tiene el permiso', async () => {
      const reader = await createRoleAndUser(token, 'lectorauth', 'get_all_projects');
      cleanup.push(() => request(app).delete(`/api/users/${reader.userId}`).set(auth(token)));
      cleanup.push(() => request(app).delete(`/api/roles/${reader.roleId}`).set(auth(token)));

      expect((await request(app).get('/api/projects').set(auth(reader.token))).status).to.equal(200);
      expect((await request(app).get('/api/users').set(auth(reader.token))).status).to.equal(403);
      expect((await request(app).get('/api/roles').set(auth(reader.token))).status).to.equal(403);
      expect((await request(app).delete(`/api/users/${reader.userId}`).set(auth(reader.token))).status).to.equal(403);
    });

    it('debe responder 404 cuando el id de la ruta no es un UUID', async () => {
      const res = await request(app).get('/api/users/no-es-uuid').set(auth(token));
      expect(res.status).to.equal(404);
    });
  });

  describe('CRUD de usuarios', () => {
    const payload = {
      fullname: 'Usuario Nuevo',
      username: 'nuevo01',
      email: 'nuevo01@test.local',
      password: 'Prueba123!',
      role_ids: [] as string[]
    };
    let createdId: string;

    it('debe crear un usuario y no devolver la contraseña', async () => {
      const res = await request(app).post('/api/users').set(auth(token)).send(payload);

      expect(res.status).to.equal(201);
      expect(res.body.data).to.not.have.property('password');
      expect(res.body.data).to.include({ username: 'nuevo01', email: 'nuevo01@test.local' });
      createdId = res.body.data.user_id;
      cleanup.push(() => request(app).delete(`/api/users/${createdId}`).set(auth(token)));
    });

    it('debe responder 409 al repetir usuario o correo', async () => {
      const res = await request(app).post('/api/users').set(auth(token)).send(payload);
      expect(res.status).to.equal(409);
    });

    it('debe responder 400 con una contraseña débil', async () => {
      const res = await request(app).post('/api/users').set(auth(token))
        .send({ ...payload, username: 'debil01', email: 'debil01@test.local', password: 'abc' });
      expect(res.status).to.equal(400);
      expect(res.body.errors).to.be.an('array').that.is.not.empty;
    });

    it('debe responder 400 con un correo inválido', async () => {
      const res = await request(app).post('/api/users').set(auth(token))
        .send({ ...payload, username: 'malcorreo', email: 'no-es-correo' });
      expect(res.status).to.equal(400);
    });

    it('debe listar con paginación y sin contraseñas', async () => {
      const res = await request(app).get('/api/users?page=1&limit=1').set(auth(token));

      expect(res.status).to.equal(200);
      expect(res.body.data).to.have.lengthOf(1);
      expect(res.body.meta).to.include({ page: 1, limit: 1 });
      expect(res.body.meta.total).to.be.at.least(2);
      expect(res.body.meta.totalPages).to.equal(res.body.meta.total);
      expect(JSON.stringify(res.body)).to.not.include('"password"');
    });

    it('debe ignorar filtros arbitrarios de la URL en el listado', async () => {
      const res = await request(app).get('/api/users?password=cualquiera&username=inexistente').set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.meta.total).to.be.at.least(2);
    });

    it('debe devolver el detalle sin contraseña', async () => {
      const res = await request(app).get(`/api/users/${createdId}`).set(auth(token));
      expect(res.status).to.equal(200);
      expect(res.body.data).to.not.have.property('password');
    });

    it('debe responder 404 para un usuario inexistente', async () => {
      const res = await request(app).get('/api/users/99999999-9999-4999-8999-999999999999').set(auth(token));
      expect(res.status).to.equal(404);
    });

    it('debe actualizar un usuario', async () => {
      const res = await request(app).put(`/api/users/${createdId}`).set(auth(token))
        .send({ ...payload, fullname: 'Nombre Actualizado' });
      expect(res.status).to.equal(200);
      expect(res.body.data.fullname).to.equal('Nombre Actualizado');
    });

    it('debe eliminar un usuario', async () => {
      const res = await request(app).delete(`/api/users/${createdId}`).set(auth(token));
      expect(res.status).to.equal(200);
      expect((await request(app).get(`/api/users/${createdId}`).set(auth(token))).status).to.equal(404);
    });
  });

  describe('cambio de contraseña propia (/api/users/change-password)', () => {
    let owner: { roleId: string; userId: string; email: string; token: string };

    before(async () => {
      owner = await createRoleAndUser(token, 'cambioclave', '');
      cleanup.push(() => request(app).delete(`/api/users/${owner.userId}`).set(auth(token)));
      cleanup.push(() => request(app).delete(`/api/roles/${owner.roleId}`).set(auth(token)));
    });

    it('debe responder 401 sin token', async () => {
      const res = await request(app).post('/api/users/change-password')
        .send({ currentPassword: 'Prueba123!', newPassword: 'Nueva123!' });
      expect(res.status).to.equal(401);
    });

    it('debe responder 400 cuando la contraseña actual es incorrecta', async () => {
      const res = await request(app).post('/api/users/change-password').set(auth(owner.token))
        .send({ currentPassword: 'Incorrecta1!', newPassword: 'Nueva123!' });
      expect(res.status).to.equal(400);
      expect(res.body.message).to.equal('La contraseña actual es incorrecta');
    });

    it('debe responder 400 cuando la nueva contraseña es débil', async () => {
      const res = await request(app).post('/api/users/change-password').set(auth(owner.token))
        .send({ currentPassword: 'Prueba123!', newPassword: 'abc' });
      expect(res.status).to.equal(400);
    });

    it('debe cambiar la contraseña: la nueva funciona y la anterior deja de funcionar', async () => {
      const res = await request(app).post('/api/users/change-password').set(auth(owner.token))
        .send({ currentPassword: 'Prueba123!', newPassword: 'Nueva123!' });
      expect(res.status).to.equal(200);

      expect(await login(owner.email, 'Nueva123!')).to.be.a('string');
      const old = await request(app).post('/api/users/login').send({ email: owner.email, password: 'Prueba123!' });
      expect(old.status).to.equal(400);
    });
  });
});
