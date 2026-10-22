// tests/integration/forecast.test.ts
import { randomUUID } from 'crypto';
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { DatabaseUtil } from '../../src/utils/db';
import * as analyticsPool from '../../src/utils/analytics_pool';
import { closeAnalyticsPool } from '../../src/utils/analytics_pool';
import { PoolSaturatedError, TaskTimeoutError } from '../../src/utils/worker_pool';
import { DAY_MS, runForecast } from '../../src/analytics/forecast';
import { EventLoopMonitor } from '../../src/utils/event_loop_monitor';

describe('Pruebas de integración: pronóstico Monte Carlo con worker threads', () => {
  let token: string;
  let blind: { roleId: string; userId: string; email: string; token: string };
  const projectIds: string[] = [];
  let counter = 0;

  const db = () => new DatabaseUtil();
  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const newProject = async (): Promise<string> => {
    const id = (await request(app).post('/api/projects').set(auth()).send({ name: `Proyecto Fc ${++counter}` })).body.data.project_id;
    projectIds.push(id);
    return id;
  };
  const addEvent = (type: string, aggregateId: string, projectId: string, at: Date, payload: object) =>
    db().getDataSource().query(
      'INSERT INTO domain_events (event_type, aggregate_id, project_id, occurred_at, payload) VALUES ($1, $2, $3, $4, $5)',
      [type, aggregateId, projectId, at, JSON.stringify(payload)]
    );
  const seedProject = async (projectId: string, cycleDays: number[], open: number) => {
    const start = new Date(Date.now() - 60 * DAY_MS);
    for (const days of cycleDays) {
      const task = randomUUID();
      await addEvent('TaskCreated', task, projectId, start, { title: 'x', projectId, assignedUserId: null, status: 'Not-Started' });
      await addEvent('TaskStatusChanged', task, projectId, start, { oldStatus: 'Not-Started', newStatus: 'In-Progress' });
      await addEvent('TaskCompleted', task, projectId, new Date(start.getTime() + days * DAY_MS), { oldStatus: 'In-Progress', newStatus: 'Completed' });
    }
    if (open > 0) {
      await db().getDataSource().query(
        `INSERT INTO domain_events (event_type, aggregate_id, project_id, payload)
         SELECT 'TaskCreated', gen_random_uuid(), $1::uuid, jsonb_build_object('title', 'abierta', 'projectId', $3::text, 'assignedUserId', NULL, 'status', 'Not-Started')
         FROM generate_series(1, $2::int)`,
        [projectId, open, projectId]
      );
    }
  };
  const forecast = (projectId: string, query = '', as = token) => request(app).get(`/api/projects/${projectId}/forecast${query}`).set(auth(as));

  before(async function () {
    this.timeout(60000);
    token = await adminToken();
    blind = await createRoleAndUser(token, 'ciegofc', 'get_all_tasks');

    const warm = await newProject();
    await seedProject(warm, [1, 2, 3], 2);
    await Promise.all([forecast(warm, '?simulations=1000'), forecast(warm, '?simulations=1000')]);
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async function () {
    this.timeout(30000);
    sinon.restore();
    await closeAnalyticsPool();
    for (const id of projectIds) await request(app).delete(`/api/projects/${id}`).set(auth());
    await request(app).delete(`/api/users/${blind.userId}`).set(auth());
    await request(app).delete(`/api/roles/${blind.roleId}`).set(auth());
  });

  it('debe calcular el pronóstico en un worker y coincidir con el cálculo directo de la misma semilla', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3, 4, 5], 3);

    const res = await forecast(projectId, '?simulations=5000&seed=123');
    const expected = runForecast({ samples: [1, 2, 3, 4, 5], remaining: 3, simulations: 5000, parallelism: 1, seed: 123 });

    expect(res.status).to.equal(200);
    expect(res.body.data).to.include({ projectId, remainingTasks: 3, completedSamples: 5, seed: 123 });
    expect(res.body.data.forecast).to.deep.equal(expected);
    expect(res.body.data.computedInMs).to.be.a('number');
  });

  it('debe dar fechas de finalización crecientes con la confianza, a partir de ahora', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [2, 4, 6, 8], 6);

    const { completionDates, forecast: result } = (await forecast(projectId, '?simulations=20000&seed=1')).body.data;
    const [p50, p85, p95] = [completionDates.p50, completionDates.p85, completionDates.p95].map((value: string) => Date.parse(value));

    expect(p50).to.be.at.most(p85);
    expect(p85).to.be.at.most(p95);
    expect(p50 - Date.now()).to.be.closeTo(result.p50Days * DAY_MS, 60_000);
    expect(result.p50Days).to.be.closeTo(30, 5);
  });

  it('debe dividir la duración entre el paralelismo', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [4, 4, 4], 6);

    const serial = (await forecast(projectId, '?simulations=2000&seed=5')).body.data.forecast;
    const parallel = (await forecast(projectId, '?simulations=2000&seed=5&parallelism=3')).body.data.forecast;
    expect(serial.p50Days).to.equal(24);
    expect(parallel.p50Days).to.equal(8);
  });

  it('debe repetir el resultado con la misma semilla y devolver la semilla usada cuando no se envía', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3, 9], 4);

    const first = (await forecast(projectId, '?simulations=3000&seed=77')).body.data;
    const second = (await forecast(projectId, '?simulations=3000&seed=77')).body.data;
    expect(second.forecast).to.deep.equal(first.forecast);

    const random = (await forecast(projectId, '?simulations=3000')).body.data;
    expect(random.seed).to.be.a('number');
    const replay = (await forecast(projectId, `?simulations=3000&seed=${random.seed}`)).body.data;
    expect(replay.forecast).to.deep.equal(random.forecast);
  });

  it('debe responder sin usar el pool cuando no quedan tareas abiertas', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3], 0);
    const pool = sinon.spy(analyticsPool, 'getAnalyticsPool');

    const res = await forecast(projectId);
    expect(res.status).to.equal(200);
    expect(res.body.data.remainingTasks).to.equal(0);
    expect(res.body.data.forecast).to.include({ p50Days: 0, p95Days: 0 });
    expect(pool.called).to.equal(false);
  });

  it('debe responder 422 cuando no hay suficientes tareas completadas', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2], 4);
    const res = await forecast(projectId);
    expect(res.status).to.equal(422);
    expect(res.body.message).to.include('al menos 3').and.include('hay 2');
  });

  it('debe validar simulations, parallelism y seed', async () => {
    const projectId = await newProject();
    const invalid = [
      'simulations=999', 'simulations=1000001', 'simulations=abc', 'simulations=2000.5',
      'parallelism=0.5', 'parallelism=51', 'parallelism=abc',
      'seed=-1', 'seed=1.5', 'seed=4294967296', 'seed=abc'
    ];
    for (const query of invalid) {
      expect((await forecast(projectId, `?${query}`)).status, query).to.equal(400);
    }
  });

  it('debe responder 404, 401 y 403 según corresponda', async () => {
    const projectId = await newProject();
    expect((await forecast('99999999-9999-4999-8999-999999999999')).status).to.equal(404);
    expect((await forecast('abc')).status).to.equal(404);
    expect((await request(app).get(`/api/projects/${projectId}/forecast`)).status).to.equal(401);
    expect((await forecast(projectId, '', blind.token)).status).to.equal(403);
  });

  it('debe responder 503 con Retry-After cuando el pool está saturado', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3], 2);
    sinon.stub(analyticsPool, 'getAnalyticsPool').returns({ runTask: async () => { throw new PoolSaturatedError(50); } } as any);

    const res = await forecast(projectId);
    expect(res.status).to.equal(503);
    expect(res.headers['retry-after']).to.equal('5');
  });

  it('debe responder 504 cuando el cálculo supera el tiempo máximo y 500 ante un error inesperado', async () => {
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3], 2);
    const stub = sinon.stub(analyticsPool, 'getAnalyticsPool');

    stub.returns({ runTask: async () => { throw new TaskTimeoutError(30000); } } as any);
    expect((await forecast(projectId)).status).to.equal(504);

    stub.returns({ runTask: async () => { throw new Error('boom'); } } as any);
    const res = await forecast(projectId);
    expect(res.status).to.equal(500);
    expect(JSON.stringify(res.body)).to.not.include('boom');
  });

  it('no debe bloquear el event loop del servidor mientras calcula, a diferencia del cálculo en el hilo principal', async function () {
    this.timeout(60000);
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3, 4, 5], 30);
    const input = { samples: [1, 2, 3, 4, 5], remaining: 30, simulations: 1_000_000, parallelism: 1, seed: 9 };

    const pooled = new EventLoopMonitor(5).start();
    await new Promise((resolve) => setTimeout(resolve, 30));
    const res = await forecast(projectId, '?simulations=1000000&seed=9');
    await new Promise((resolve) => setTimeout(resolve, 50));
    const pooledDelay = pooled.stop().delayMaxMs;
    expect(res.status).to.equal(200);
    expect(res.body.data.forecast).to.deep.equal(runForecast(input));

    const inline = new EventLoopMonitor(5).start();
    await new Promise((resolve) => setTimeout(resolve, 30));
    runForecast(input);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const inlineDelay = inline.stop().delayMaxMs;

    expect(inlineDelay, 'el cálculo en el hilo principal debe bloquear el loop').to.be.greaterThan(150);
    expect(pooledDelay, 'con worker threads el loop sigue libre').to.be.below(inlineDelay / 2);
    expect(pooledDelay).to.be.below(150);
  });

  it('debe atender a la vez varios pronósticos sin perder ninguno', async function () {
    this.timeout(60000);
    const projectId = await newProject();
    await seedProject(projectId, [1, 2, 3, 4], 8);

    const results = await Promise.all(Array.from({ length: 6 }, (_, index) => forecast(projectId, `?simulations=20000&seed=${index}`)));
    expect(results.map((res) => res.status)).to.deep.equal([200, 200, 200, 200, 200, 200]);
    expect(results.map((res) => res.body.data.seed)).to.deep.equal([0, 1, 2, 3, 4, 5]);
  });
});
