// tests/integration/queue_board.test.ts
import express from 'express';
import request from 'supertest';
import { expect } from 'chai';
import { mountQueueBoard } from '../../src/monitor/queue_board';

const basic = (user: string, password: string) => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`;

describe('Pruebas de integración: panel de colas (/admin/queues)', () => {
  const saved = { user: process.env.QUEUE_BOARD_USER, password: process.env.QUEUE_BOARD_PASSWORD };

  afterEach(() => {
    if (saved.user === undefined) delete process.env.QUEUE_BOARD_USER;
    else process.env.QUEUE_BOARD_USER = saved.user;
    if (saved.password === undefined) delete process.env.QUEUE_BOARD_PASSWORD;
    else process.env.QUEUE_BOARD_PASSWORD = saved.password;
  });

  const mountWith = (user?: string, password?: string) => {
    if (user === undefined) delete process.env.QUEUE_BOARD_USER;
    else process.env.QUEUE_BOARD_USER = user;
    if (password === undefined) delete process.env.QUEUE_BOARD_PASSWORD;
    else process.env.QUEUE_BOARD_PASSWORD = password;

    const app = express();
    mountQueueBoard(app);
    return app;
  };

  it('no debe montar el panel cuando faltan las credenciales', async () => {
    expect((await request(mountWith(undefined, undefined)).get('/admin/queues/')).status).to.equal(404);
    expect((await request(mountWith('admin', undefined)).get('/admin/queues/')).status).to.equal(404);
  });

  it('debe pedir autenticación básica cuando no se envían credenciales', async () => {
    const res = await request(mountWith('admin', 'clave-secreta')).get('/admin/queues/');
    expect(res.status).to.equal(401);
    expect(res.headers['www-authenticate']).to.include('Basic');
  });

  it('debe rechazar credenciales incorrectas', async () => {
    const app = mountWith('admin', 'clave-secreta');
    expect((await request(app).get('/admin/queues/').set('Authorization', basic('admin', 'otra'))).status).to.equal(401);
    expect((await request(app).get('/admin/queues/').set('Authorization', basic('otro', 'clave-secreta'))).status).to.equal(401);
    expect((await request(app).get('/admin/queues/').set('Authorization', 'Bearer algo')).status).to.equal(401);
    expect((await request(app).get('/admin/queues/').set('Authorization', 'Basic ' + Buffer.from('sin-dos-puntos').toString('base64'))).status).to.equal(401);
  });

  it('debe permitir el acceso con las credenciales correctas', async () => {
    const res = await request(mountWith('admin', 'clave-secreta')).get('/admin/queues/').set('Authorization', basic('admin', 'clave-secreta'));
    expect(res.status).to.equal(200);
    expect(res.headers['content-type']).to.include('text/html');
  });
});
