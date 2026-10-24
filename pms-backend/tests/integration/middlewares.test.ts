// tests/integration/middlewares.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import * as jwt from 'jsonwebtoken';
import { app } from '../helpers/api';
import { SERVER_CONST } from '../../src/utils/common';
import { UsersUtil } from '../../src/components/users/users_controller';

describe('Pruebas de integración: middlewares de Express', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('debe responder pong en /ping', async () => {
    const res = await request(app).get('/ping');
    expect(res.status).to.equal(200);
    expect(res.text).to.equal('pong');
  });

  it('debe responder 404 en formato JSON para rutas inexistentes', async () => {
    const res = await request(app).get('/api/ruta-que-no-existe');
    expect(res.status).to.equal(404);
    expect(res.headers['content-type']).to.include('application/json');
    expect(res.body).to.include({ statusCode: 404, status: 'error' });
    expect(res.body.message).to.include('Ruta no encontrada');
  });

  it('debe responder 400 en JSON cuando el cuerpo es JSON malformado', async () => {
    const res = await request(app).post('/api/users/login').set('Content-Type', 'application/json').send('{"email": ');
    expect(res.status).to.equal(400);
    expect(res.body).to.include({ status: 'error' });
  });

  it('debe responder 413 cuando el cuerpo supera los 10 kb', async () => {
    const res = await request(app).post('/api/users/login').send({ email: 'a@test.local', password: 'x'.repeat(12 * 1024) });
    expect(res.status).to.equal(413);
    expect(res.body.status).to.equal('error');
  });

  it('debe enviar cabeceras de seguridad de helmet y ocultar X-Powered-By', async () => {
    const res = await request(app).get('/ping');
    expect(res.headers['x-content-type-options']).to.equal('nosniff');
    expect(res.headers['x-frame-options']).to.exist;
    expect(res.headers).to.not.have.property('x-powered-by');
  });

  it('no debe exponer detalles internos ni la traza en errores 500', async () => {
    sinon.stub(UsersUtil, 'getUserFromUsername').rejects(new Error('detalle interno secreto'));
    sinon.stub(console, 'error');
    const token = jwt.sign({ username: 'cualquiera' }, SERVER_CONST.JWTSECRET, { expiresIn: 60 });

    const res = await request(app).get('/api/projects').set('Authorization', `Bearer ${token}`);

    expect(res.status).to.equal(500);
    expect(res.body.message).to.equal('Error interno del servidor');
    expect(JSON.stringify(res.body)).to.not.include('secreto').and.not.include('stack');
  });
});
