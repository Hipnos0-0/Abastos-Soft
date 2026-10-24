// tests/integration/password_reset.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import * as jwt from 'jsonwebtoken';
import * as emailUtil from '../../src/utils/email_util';
import { app, adminToken, createRoleAndUser, login } from '../helpers/api';
import { SERVER_CONST } from '../../src/utils/common';

describe('Pruebas de integración: recuperación de contraseña', () => {
  let token: string;
  let account: { roleId: string; userId: string; email: string; token: string };
  let sendMail: sinon.SinonStub;

  const tokenFromMail = (): string => {
    const html: string = sendMail.firstCall.args[2];
    return /token=([^"]+)"/.exec(html)![1];
  };

  before(async () => {
    token = await adminToken();
    account = await createRoleAndUser(token, 'recupera', '');
  });

  beforeEach(() => {
    sendMail = sinon.stub(emailUtil, 'sendMail').resolves(true);
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async () => {
    const auth = { Authorization: `Bearer ${token}` };
    await request(app).delete(`/api/users/${account.userId}`).set(auth);
    await request(app).delete(`/api/roles/${account.roleId}`).set(auth);
  });

  describe('forgot-password', () => {
    it('debe enviar el correo con un enlace que contiene el token', async () => {
      const res = await request(app).post('/api/users/forgot-password').send({ email: account.email });

      expect(res.status).to.equal(200);
      expect(sendMail.calledOnce).to.equal(true);
      const [to, subject, html] = sendMail.firstCall.args;
      expect(to).to.equal(account.email);
      expect(subject).to.include('Recuperación de Contraseña');
      expect(html).to.include('reset-password?token=');
    });

    it('debe emitir un token que vence en una hora y no sirve como sesión', async () => {
      await request(app).post('/api/users/forgot-password').send({ email: account.email });
      const decoded = jwt.verify(tokenFromMail(), SERVER_CONST.JWTSECRET) as any;

      expect(decoded.email).to.equal(account.email);
      expect(decoded.exp - decoded.iat).to.equal(3600);
      expect((await request(app).get('/api/users').set('Authorization', `Bearer ${tokenFromMail()}`)).status).to.equal(401);
    });

    it('debe responder 400 cuando falta el correo, sin generar un token para otro usuario', async () => {
      const res = await request(app).post('/api/users/forgot-password').send({});
      expect(res.status).to.equal(400);
      expect(sendMail.called).to.equal(false);
    });

    it('debe responder 404 cuando el correo no está registrado y no enviar nada', async () => {
      const res = await request(app).post('/api/users/forgot-password').send({ email: 'nadie@test.local' });
      expect(res.status).to.equal(404);
      expect(sendMail.called).to.equal(false);
    });

    it('debe responder 500 cuando falla el envío del correo', async () => {
      sendMail.resolves(false);
      const res = await request(app).post('/api/users/forgot-password').send({ email: account.email });
      expect(res.status).to.equal(500);
      expect(res.body.message).to.equal('Fallo al enviar el correo de recuperación');
    });
  });

  describe('reset-password', () => {
    it('debe restablecer la contraseña con el token del correo', async () => {
      await request(app).post('/api/users/forgot-password').send({ email: account.email });

      const res = await request(app).post('/api/users/reset-password').send({ token: tokenFromMail(), newPassword: 'Reinicio1!' });

      expect(res.status).to.equal(200);
      expect(res.body.message).to.equal('Contraseña restablecida');
      expect(await login(account.email, 'Reinicio1!')).to.be.a('string');
      expect((await request(app).post('/api/users/login').send({ email: account.email, password: 'Prueba123!' })).status).to.equal(400);
    });

    it('debe responder 400 con una contraseña débil o sin token, sin cambiar nada', async () => {
      await request(app).post('/api/users/forgot-password').send({ email: account.email });
      const valid = tokenFromMail();

      expect((await request(app).post('/api/users/reset-password').send({ token: valid, newPassword: 'abc' })).status).to.equal(400);
      expect((await request(app).post('/api/users/reset-password').send({ token: valid })).status).to.equal(400);
      expect((await request(app).post('/api/users/reset-password').send({ newPassword: 'Reinicio1!' })).status).to.equal(400);
      expect((await request(app).post('/api/users/login').send({ email: account.email, password: 'abc' })).status).to.equal(400);
    });

    it('debe responder 400 con un token inválido o vencido', async () => {
      expect((await request(app).post('/api/users/reset-password').send({ token: 'invalido', newPassword: 'Reinicio1!' })).status).to.equal(400);

      const expired = jwt.sign({ email: account.email }, SERVER_CONST.JWTSECRET, { expiresIn: -10 });
      expect((await request(app).post('/api/users/reset-password').send({ token: expired, newPassword: 'Reinicio1!' })).status).to.equal(400);
    });

    it('debe responder 404 cuando el usuario del token ya no existe', async () => {
      const orphan = jwt.sign({ email: 'borrado@test.local' }, SERVER_CONST.JWTSECRET, { expiresIn: '1h' });
      const res = await request(app).post('/api/users/reset-password').send({ token: orphan, newPassword: 'Reinicio1!' });
      expect(res.status).to.equal(404);
    });
  });
});
