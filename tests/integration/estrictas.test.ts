import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { RedisClient } from '../../src/infrastructure/cache/RedisClient';

describe('Contratos de las suites estrictas', () => {
  beforeAll(async () => {
    await iniciarServidor();
  });

  afterAll(async () => {
    const redis = await RedisClient.disponible();
    if (redis) {
      const claves = await redis.keys('rl:login:*');
      if (claves.length) await redis.del(...claves);
    }
    await detenerServidor();
  });

  it('GET /api/v1/productos es público y devuelve el objeto pagination', async () => {
    const res = await api().get('/api/v1/productos?page=1&limit=5');
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    expect(res.body.pagination).toEqual(
      expect.objectContaining({ page: 1, limit: 5, total: expect.any(Number) }),
    );
  });

  it('el catálogo protegido sigue exigiendo token', async () => {
    expect((await api().get('/api/v1/productores')).status).toBe(401);
  });

  it('el login responde 429 con Retry-After tras demasiados intentos fallidos', async () => {
    const email = `limite-${Date.now()}@pruebas.test`;
    let ultimo = 0;
    let retry: string | undefined;
    for (let i = 0; i < 8; i++) {
      const res = await api()
        .post('/api/v1/auth/login')
        .send({ email, password: `mala_${i}` });
      ultimo = res.status;
      if (res.status === 429) {
        retry = res.headers['retry-after'];
        break;
      }
      expect(res.status).toBe(401);
    }
    expect(ultimo).toBe(429);
    expect(Number(retry)).toBeGreaterThan(0);
  });
});
