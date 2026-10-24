// tests/unit/worker_pool.test.ts
import path from 'node:path';
import { expect } from 'chai';
import {
  PoolClosedError, PoolSaturatedError, PoolUnavailableError, TaskTimeoutError, WorkerCrashedError, WorkerPool, workerExecArgv
} from '../../src/utils/worker_pool';

const FIXTURES = path.resolve(__dirname, '../fixtures/workers');
const ECHO = path.join(FIXTURES, 'echo_worker.js');
const CRASHING = path.join(FIXTURES, 'crashing_worker.js');

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const rejection = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('Pruebas unitarias: WorkerPool de worker threads', () => {
  const pools: WorkerPool[] = [];
  const create = (threads: number, options: ConstructorParameters<typeof WorkerPool>[2] = {}, file = ECHO) => {
    const pool = new WorkerPool(file, threads, { respawnDelayMs: 5, ...options });
    pools.push(pool);
    return pool;
  };

  afterEach(async () => {
    await Promise.all(pools.splice(0).map((pool) => pool.close()));
  });

  describe('ejecución', () => {
    it('debe resolver cada tarea con el resultado del worker', async () => {
      const pool = create(2);
      expect((await pool.runTask({ op: 'echo', value: 7 })).value).to.equal(7);
      expect(pool.stats()).to.include({ size: 2, completed: 1, failed: 0, queued: 0 });
    });

    it('debe devolver tal cual los mensajes que no siguen el protocolo { result }', async () => {
      expect(await create(1).runTask({ op: 'raw', value: 'x' })).to.deep.equal({ plain: 'x' });
    });

    it('debe reutilizar los mismos hilos para muchas tareas', async () => {
      const pool = create(3);
      const results = await Promise.all(Array.from({ length: 30 }, (_, value) => pool.runTask({ op: 'echo', value })));

      expect(new Set(results.map((item) => item.threadId)).size).to.be.at.most(3);
      expect(results.map((item) => item.value)).to.deep.equal(Array.from({ length: 30 }, (_, value) => value));
      expect(pool.stats().respawns).to.equal(0);
    });

    it('debe ejecutar las tareas en paralelo hasta el tamaño del pool', async () => {
      const wide = create(4);
      await Promise.all(Array.from({ length: 4 }, () => wide.runTask({ op: 'echo', value: 0 })));

      const startedWide = Date.now();
      await Promise.all(Array.from({ length: 4 }, () => wide.runTask({ op: 'sleep', ms: 250, value: 0 })));
      const wideMs = Date.now() - startedWide;

      const narrow = create(1);
      await narrow.runTask({ op: 'echo', value: 0 });
      const startedNarrow = Date.now();
      await Promise.all(Array.from({ length: 4 }, () => narrow.runTask({ op: 'sleep', ms: 250, value: 0 })));
      const narrowMs = Date.now() - startedNarrow;

      expect(wideMs).to.be.below(600);
      expect(narrowMs).to.be.at.least(950);
    });

    it('debe atender la cola en orden de llegada', async () => {
      const pool = create(1);
      const order: number[] = [];
      await Promise.all([0, 1, 2, 3, 4].map((value) => pool.runTask({ op: 'echo', value }).then(() => order.push(value))));
      expect(order).to.deep.equal([0, 1, 2, 3, 4]);
    });

    it('debe rechazar con el nombre y mensaje del error controlado sin reemplazar el hilo', async () => {
      const pool = create(1);
      const error = await rejection(pool.runTask({ op: 'protocolError' }));

      expect(error.name).to.equal('RangeError');
      expect(error.message).to.equal('fallo controlado');
      expect((await pool.runTask({ op: 'echo', value: 1 })).value).to.equal(1);
      expect(pool.stats()).to.include({ respawns: 0, failed: 1, completed: 1 });
    });
  });

  describe('fallos del worker', () => {
    it('debe rechazar la tarea por una excepción no controlada, reemplazar el hilo y seguir con la cola', async () => {
      const pool = create(1);
      const failing = pool.runTask({ op: 'throw' });
      const queued = [pool.runTask({ op: 'echo', value: 1 }), pool.runTask({ op: 'echo', value: 2 })];

      expect((await rejection(failing)).message).to.equal('excepción no controlada');
      expect((await Promise.all(queued)).map((item) => item.value)).to.deep.equal([1, 2]);
      expect(pool.stats().respawns).to.equal(1);
    });

    it('debe rechazar con WorkerCrashedError cuando el hilo sale sin enviar respuesta', async () => {
      const pool = create(1);
      const error = await rejection(pool.runTask({ op: 'exit', code: 0 }));

      expect(error).to.be.instanceOf(WorkerCrashedError);
      expect((await pool.runTask({ op: 'echo', value: 3 })).value).to.equal(3);
    });

    it('no debe entregar tareas a un worker que murió estando libre', async () => {
      const pool = create(1);
      expect((await pool.runTask({ op: 'exitLater', value: 1 })).value).to.equal(1);
      await sleep(150);

      expect((await pool.runTask({ op: 'echo', value: 2 })).value).to.equal(2);
      expect(pool.stats().respawns).to.be.at.least(1);
    });

    it('debe vencer una tarea colgada, terminar su hilo y recuperarse', async () => {
      const pool = create(1, { taskTimeoutMs: 150 });
      const started = Date.now();
      const error = await rejection(pool.runTask({ op: 'hang' }));

      expect(error).to.be.instanceOf(TaskTimeoutError);
      expect(Date.now() - started).to.be.below(1500);
      expect((await pool.runTask({ op: 'echo', value: 4 })).value).to.equal(4);
      expect(pool.stats().respawns).to.equal(1);
    });

    it('no debe cancelar una tarea que termina antes del tiempo máximo', async () => {
      const pool = create(1, { taskTimeoutMs: 400 });
      expect((await pool.runTask({ op: 'sleep', ms: 100, value: 5 })).value).to.equal(5);
      await sleep(500);
      expect((await pool.runTask({ op: 'echo', value: 6 })).value).to.equal(6);
      expect(pool.stats().respawns).to.equal(0);
    });

    it('no debe reaparecer sin fin cuando el worker no puede arrancar: queda no disponible', async () => {
      const pool = create(2, { maxConsecutiveFailures: 3 }, CRASHING);
      const first = pool.runTask({ op: 'echo', value: 1 });
      const error = await rejection(first);

      expect([PoolUnavailableError.name, 'Error', WorkerCrashedError.name]).to.include(error.name);
      await sleep(400);
      const stats = pool.stats();
      expect(stats.respawns).to.be.at.most(6);
      expect((await rejection(pool.runTask({ op: 'echo', value: 2 }))).name).to.equal('PoolUnavailableError');
      expect(pool.stats().respawns).to.equal(stats.respawns);
    });

    it('debe rechazar las tareas encoladas cuando todos los workers fallan al arrancar', async () => {
      const pool = create(1, { maxConsecutiveFailures: 2 }, CRASHING);
      const results = await Promise.all([1, 2, 3].map((value) => rejection(pool.runTask({ op: 'echo', value }))));
      expect(results.every((error) => error instanceof Error)).to.equal(true);
    });

    it('debe emitir workerError con cada fallo', async () => {
      const pool = create(1);
      const errors: Error[] = [];
      pool.on('workerError', (error) => errors.push(error));
      await rejection(pool.runTask({ op: 'throw' }));
      expect(errors.map((error) => error.message)).to.deep.equal(['excepción no controlada']);
    });
  });

  describe('límites y cierre', () => {
    it('debe rechazar con PoolSaturatedError cuando la cola está llena', async () => {
      const pool = create(1, { maxQueue: 2 });
      const running = pool.runTask({ op: 'sleep', ms: 200, value: 0 });
      const queued = [pool.runTask({ op: 'echo', value: 1 }), pool.runTask({ op: 'echo', value: 2 })];
      const error = await rejection(pool.runTask({ op: 'echo', value: 3 }));

      expect(error).to.be.instanceOf(PoolSaturatedError);
      await Promise.all([running, ...queued]);
      expect((await pool.runTask({ op: 'echo', value: 4 })).value).to.equal(4);
    });

    it('debe rechazar las tareas pendientes y en curso al cerrar, y las nuevas después', async () => {
      const pool = create(1);
      const running = rejection(pool.runTask({ op: 'hang' }));
      const queued = rejection(pool.runTask({ op: 'echo', value: 1 }));
      await sleep(50);
      await pool.close();

      expect(await running).to.be.instanceOf(PoolClosedError);
      expect(await queued).to.be.instanceOf(PoolClosedError);
      expect(await rejection(pool.runTask({ op: 'echo', value: 2 }))).to.be.instanceOf(PoolClosedError);
      expect(pool.stats().size).to.equal(0);
    });

    it('debe poder cerrarse varias veces y no reemplazar hilos tras cerrar', async () => {
      const pool = create(2);
      await pool.close();
      await pool.close();
      await sleep(100);
      expect(pool.stats()).to.include({ size: 0, respawns: 0 });
    });

    it('debe validar el número de hilos', () => {
      for (const threads of [0, -1, 1.5, NaN]) {
        expect(() => new WorkerPool(ECHO, threads), String(threads)).to.throw(RangeError);
      }
    });

    it('debe pedir ts-node solo para workers escritos en TypeScript', () => {
      expect(workerExecArgv('/ruta/worker.ts')).to.deep.equal(['--require', 'ts-node/register']);
      expect(workerExecArgv('/ruta/worker.js')).to.deep.equal([]);
    });
  });
});
