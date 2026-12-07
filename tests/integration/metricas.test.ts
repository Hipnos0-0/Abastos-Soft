import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';
import { CrudConCache } from '../../src/infrastructure/cache/CrudConCache';
import type { ICrudRepository } from '../../src/domain/repositories/ICrudRepository';

interface Metricas {
  postgres: {
    conexionesActivas: number;
    conexionesMaximas: number;
    usoPorcentaje: number;
    pool: { total: number; ociosas: number; esperando: number; maximo: number };
  };
  cache: { hits: number; misses: number; total: number; hitRatio: number | null };
}

describe('Métricas del pool de PostgreSQL y de la caché (e5.2)', () => {
  let admin: string;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
  });

  afterAll(detenerServidor);

  const leer = async (): Promise<Metricas> =>
    (await api().get('/api/v1/metricas').set(conToken(admin))).body as Metricas;

  it('exige autenticación (401) y rol de administrador (403)', async () => {
    expect((await api().get('/api/v1/metricas')).status).toBe(401);
    const productor = await tokenDeRol('productor');
    expect((await api().get('/api/v1/metricas').set(conToken(productor))).status).toBe(403);
    const cajero = await tokenDeRol('cajero_bascula');
    expect((await api().get('/api/v1/metricas').set(conToken(cajero))).status).toBe(403);
  });

  it('informa las conexiones de PostgreSQL y el estado del pool', async () => {
    const m = await leer();
    expect(m.postgres.conexionesActivas).toBeGreaterThan(0);
    expect(m.postgres.conexionesMaximas).toBeGreaterThanOrEqual(m.postgres.conexionesActivas);
    expect(m.postgres.usoPorcentaje).toBeGreaterThan(0);
    expect(m.postgres.usoPorcentaje).toBeLessThanOrEqual(100);
    expect(m.postgres.pool.esperando).toBe(0);
    expect(m.postgres.pool.maximo).toBeGreaterThanOrEqual(2);
  });

  it('cuenta los aciertos y fallos de la caché (Cache Hit Ratio)', async () => {
    const antes = await leer();
    const consulta = `/api/v1/productoagricolas?nombre=metricas-${Date.now()}&limit=5`;
    await api().get(consulta).set(conToken(admin)); // fallo: se llena la caché
    await api().get(consulta).set(conToken(admin)); // acierto
    await api().get(consulta).set(conToken(admin)); // acierto
    await new Promise((resolver) => setTimeout(resolver, 150)); // los contadores no bloquean la petición
    const despues = await leer();
    expect(despues.cache.misses - antes.cache.misses).toBeGreaterThanOrEqual(1);
    expect(despues.cache.hits - antes.cache.hits).toBeGreaterThanOrEqual(2);
    expect(despues.cache.hitRatio).toBeGreaterThan(0);
    expect(despues.cache.hitRatio).toBeLessThanOrEqual(1);
  });

  it('solo acepta GET', async () => {
    const r = await api().post('/api/v1/metricas').set(conToken(admin)).send({});
    expect([404, 405]).toContain(r.status);
  });
});

describe('Estampida de caché: consultas idénticas simultáneas', () => {
  it('200 consultas iguales con la caché vacía llegan una sola vez a la base de datos', async () => {
    let consultas = 0;
    const interno = {
      listar: async () => {
        consultas += 1;
        await new Promise((resolver) => setTimeout(resolver, 60));
        return [[{ id: 1 }], 1] as [Array<{ id: number }>, number];
      },
    } as unknown as ICrudRepository<{ id: number }>;
    const repo = new CrudConCache(interno, `estampida-${Date.now()}`, 30);
    const consulta = { page: 1, limit: 10, sortBy: 'id', order: 'ASC' } as never;

    const resultados = await Promise.all(Array.from({ length: 200 }, () => repo.listar(consulta)));

    expect(consultas).toBe(1);
    expect(resultados.every(([filas, total]) => filas.length === 1 && total === 1)).toBe(true);
    await Promise.all([]);
  });
});
