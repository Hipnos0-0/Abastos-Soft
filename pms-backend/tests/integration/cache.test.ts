// tests/integration/cache.test.ts
import request from 'supertest';
import { expect } from 'chai';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { CacheUtil } from '../../src/utils/cache_util';

const waitForRedis = async (timeoutMs: number): Promise<boolean> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await CacheUtil.set('TestCache', 'ping', { ok: true })) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
};

describe('Pruebas de integración: caché con Redis', () => {
  let token: string;

  before(async function () {
    this.timeout(10000);
    new CacheUtil();
    if (!(await waitForRedis(5000))) this.skip();
    token = await adminToken();
  });

  after(async () => {
    await CacheUtil.remove('TestCache', 'ping');
    await CacheUtil.remove('TestCache', 'doc');
  });

  const auth = () => ({ Authorization: `Bearer ${token}` });

  describe('CacheUtil', () => {
    it('debe guardar y recuperar un documento JSON', async () => {
      expect(await CacheUtil.set('TestCache', 'doc', { name: 'Ismael', roles: ['a', 'b'] })).to.equal(true);
      expect(await CacheUtil.get('TestCache', 'doc')).to.deep.equal({ name: 'Ismael', roles: ['a', 'b'] });
    });

    it('debe devolver null para una clave que no existe', async () => {
      expect(await CacheUtil.get('TestCache', 'no-existe')).to.equal(null);
    });

    it('debe eliminar una clave', async () => {
      await CacheUtil.set('TestCache', 'doc', { a: 1 });
      await CacheUtil.remove('TestCache', 'doc');
      expect(await CacheUtil.get('TestCache', 'doc')).to.equal(null);
    });

    it('debe asignar un tiempo de vida a cada entrada', () => {
      expect(CacheUtil.TTL_SECONDS).to.equal(3600);
    });
  });

  describe('cache-aside de usuarios', () => {
    let reader: { roleId: string; userId: string; email: string; token: string };

    before(async () => {
      reader = await createRoleAndUser(token, 'cacheuser', '');
    });

    after(async () => {
      await request(app).delete(`/api/users/${reader.userId}`).set(auth());
      await request(app).delete(`/api/roles/${reader.roleId}`).set(auth());
    });

    it('debe guardar el usuario en caché al consultarlo, sin contraseña', async () => {
      await CacheUtil.remove('User', reader.userId);

      const first = await request(app).get(`/api/users/${reader.userId}`).set(auth());
      expect(first.status).to.equal(200);

      const cached = await CacheUtil.get('User', reader.userId);
      expect(cached).to.include({ user_id: reader.userId, email: reader.email });
      expect(cached).to.not.have.property('password');
    });

    it('debe responder desde la caché con el mismo contenido', async () => {
      const first = await request(app).get(`/api/users/${reader.userId}`).set(auth());
      const second = await request(app).get(`/api/users/${reader.userId}`).set(auth());
      expect(second.body).to.deep.equal(first.body);
    });

    it('debe invalidar la entrada al actualizar el usuario', async () => {
      await request(app).get(`/api/users/${reader.userId}`).set(auth());
      expect(await CacheUtil.get('User', reader.userId)).to.not.equal(null);

      const res = await request(app).put(`/api/users/${reader.userId}`).set(auth()).send({
        fullname: 'Nombre Cacheado', username: 'cacheuser', email: reader.email, password: 'Prueba123!', role_ids: [reader.roleId]
      });
      expect(res.status).to.equal(200);
      expect(await CacheUtil.get('User', reader.userId)).to.equal(null);

      const fresh = await request(app).get(`/api/users/${reader.userId}`).set(auth());
      expect(fresh.body.data.fullname).to.equal('Nombre Cacheado');
    });

    it('debe invalidar la entrada al cambiar la contraseña', async () => {
      await request(app).get(`/api/users/${reader.userId}`).set(auth());
      expect(await CacheUtil.get('User', reader.userId)).to.not.equal(null);

      const res = await request(app).post('/api/users/change-password')
        .set('Authorization', `Bearer ${reader.token}`)
        .send({ currentPassword: 'Prueba123!', newPassword: 'Nueva123!' });
      expect(res.status).to.equal(200);
      expect(await CacheUtil.get('User', reader.userId)).to.equal(null);
    });

    it('debe invalidar la entrada al eliminar el usuario', async () => {
      const temp = await createRoleAndUser(token, 'cachedel', '');
      await request(app).get(`/api/users/${temp.userId}`).set(auth());
      expect(await CacheUtil.get('User', temp.userId)).to.not.equal(null);

      await request(app).delete(`/api/users/${temp.userId}`).set(auth());
      await request(app).delete(`/api/roles/${temp.roleId}`).set(auth());
      expect(await CacheUtil.get('User', temp.userId)).to.equal(null);
    });
  });
});
