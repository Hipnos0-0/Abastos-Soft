// tests/integration/rate_limit.test.ts
import request from 'supertest';
import { expect } from 'chai';
import IORedis from 'ioredis';
import { createApp } from '../../src/app';
import { REDIS_CONNECTION } from '../../src/utils/notification_util';

const PREFIX = 'rl-test:';

describe('Pruebas de integración: límite de peticiones (rate limit)', () => {
  const saved = { env: process.env.NODE_ENV, max: process.env.RATE_LIMIT_MAX, prefix: process.env.RATE_LIMIT_PREFIX };
  let redis: IORedis;
  let redisAvailable = true;
  let app: ReturnType<typeof createApp>;

  before(async function () {
    this.timeout(10000);
    redis = new IORedis({ ...REDIS_CONNECTION, lazyConnect: true, maxRetriesPerRequest: 1 });
    redis.on('error', () => undefined);
    try {
      await redis.connect();
      const keys = await redis.keys(`${PREFIX}*`);
      if (keys.length) await redis.del(...keys);
    } catch {
      redisAvailable = false;
    }
    if (!redisAvailable) this.skip();

    process.env.NODE_ENV = 'production';
    process.env.RATE_LIMIT_MAX = '3';
    process.env.RATE_LIMIT_PREFIX = PREFIX;
    app = createApp();
  });

  after(async () => {
    process.env.NODE_ENV = saved.env;
    if (saved.max === undefined) delete process.env.RATE_LIMIT_MAX;
    else process.env.RATE_LIMIT_MAX = saved.max;
    if (saved.prefix === undefined) delete process.env.RATE_LIMIT_PREFIX;
    else process.env.RATE_LIMIT_PREFIX = saved.prefix;

    if (redisAvailable) {
      const keys = await redis.keys(`${PREFIX}*`);
      if (keys.length) await redis.del(...keys);
    }
    redis.disconnect();
  });

  it('debe informar el límite y las peticiones restantes en las cabeceras', async () => {
    const res = await request(app).get('/api/ruta-publica');
    const headerNames = Object.keys(res.headers).filter((name) => name.includes('ratelimit'));
    expect(headerNames).to.not.be.empty;
  });

  it('debe responder 429 en JSON al superar el límite y guardar el contador en Redis', async () => {
    let last = await request(app).get('/api/ruta-publica');
    for (let i = 0; i < 3; i++) last = await request(app).get('/api/ruta-publica');

    expect(last.status).to.equal(429);
    expect(last.body).to.include({ statusCode: 429, status: 'error' });
    expect(last.body.message).to.include('Demasiadas solicitudes');
    expect((await redis.keys(`${PREFIX}*`)).length).to.be.at.least(1);
  });

  it('no debe limitar las rutas fuera de /api', async () => {
    for (let i = 0; i < 6; i++) {
      expect((await request(app).get('/ping')).status).to.equal(200);
    }
  });
});
