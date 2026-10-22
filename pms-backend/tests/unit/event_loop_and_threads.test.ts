// tests/unit/event_loop_and_threads.test.ts
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { expect } from 'chai';
import { EventLoopMonitor, busyWait, measureBlockingUtilization } from '../../src/utils/event_loop_monitor';
import { runEventLoopDemo } from '../../src/demos/event_loop_demo';
import { incrementSharedCounter } from '../../src/demos/shared_memory_demo';
import { ChildCrashedError, ChildTimeoutError, runInChildProcess } from '../../src/utils/child_compute';
import { heavyCalc } from '../../src/services/heavy_calc_process';
import { MAX_THREADPOOL_SIZE, MIN_THREADPOOL_SIZE, configureThreadPool } from '../../src/utils/threadpool';

const FIXTURES = path.resolve(__dirname, '../fixtures/workers');
const CHILD_MODES = path.join(FIXTURES, 'child_modes.js');
const HEAVY = path.resolve(__dirname, '../../src/services/heavy_calc_process.ts');

const rejection = async (promise: Promise<unknown>): Promise<any> => {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('Pruebas unitarias: event loop, procesos hijo e hilos', () => {
  describe('orden del event loop (demostración)', () => {
    it('debe ejecutar el código síncrono, luego nextTick, luego las promesas y después las macrotareas', async () => {
      const log: string[] = [];
      await runEventLoopDemo((message) => log.push(message));
      const numbers = log.map((line) => Number.parseInt(line, 10));

      expect(numbers.slice(0, 4)).to.deep.equal([1, 6, 2, 3]);
      expect(numbers.slice(4)).to.have.members([4, 5, 7, 8]);
    });

    it('dentro de una E/S, setImmediate siempre va antes que setTimeout', async () => {
      for (let round = 0; round < 5; round++) {
        const log: string[] = [];
        await runEventLoopDemo((message) => log.push(message));
        expect(log.findIndex((line) => line.startsWith('7.'))).to.be.lessThan(log.findIndex((line) => line.startsWith('8.')));
      }
    });
  });

  describe('EventLoopMonitor y utilización del loop', () => {
    it('debe medir un bloqueo síncrono como retraso del loop y alta utilización', async function () {
      this.timeout(10000);
      const snapshot = await measureBlockingUtilization(150);

      expect(snapshot.utilization).to.be.greaterThan(0.4).and.at.most(1);
      expect(snapshot.activeMs).to.be.at.least(140);
      expect(snapshot.delayMaxMs).to.be.at.least(100);
    });

    it('debe medir un retraso pequeño cuando el loop no se bloquea', async () => {
      const monitor = new EventLoopMonitor(5).start();
      await new Promise((resolve) => setTimeout(resolve, 120));
      const snapshot = monitor.stop();
      expect(snapshot.delayMaxMs).to.be.below(80);
      expect(snapshot.utilization).to.be.below(0.5);
    });

    it('debe exigir iniciar el monitor antes de leerlo y no poder detenerse dos veces', () => {
      const monitor = new EventLoopMonitor();
      expect(() => monitor.snapshot()).to.throw('El monitor no está iniciado');
      monitor.start();
      monitor.stop();
      expect(() => monitor.stop()).to.throw('El monitor no está iniciado');
    });

    it('busyWait debe bloquear aproximadamente el tiempo pedido', () => {
      const started = Date.now();
      busyWait(60);
      expect(Date.now() - started).to.be.within(55, 200);
    });

    it('el ejemplo del libro mide 0 % porque se ejecuta antes de que arranque el loop; la utilidad corregida no', function () {
      this.timeout(30000);
      const bookSnippet = `
        const { performance } = require('node:perf_hooks');
        const inicial = performance.eventLoopUtilization();
        const t = Date.now(); while (Date.now() - t < 150) {}
        console.log((performance.eventLoopUtilization(inicial).utilization * 100).toFixed(2));`;
      const book = spawnSync(process.execPath, ['-e', bookSnippet], { encoding: 'utf8' });
      expect(book.stdout.trim()).to.equal('0.00');

      const fixed = spawnSync(process.execPath, ['--require', 'ts-node/register', path.resolve(__dirname, '../../src/demos/event_loop_utilization.ts')], { encoding: 'utf8' });
      const utilization = Number.parseFloat((fixed.stdout.match(/Utilización del Event Loop: ([\d.]+)%/) as RegExpMatchArray)[1]);
      expect(utilization).to.be.greaterThan(40);
    });
  });

  describe('memoria compartida con Atomics (demostración)', () => {
    it('debe sumar exactamente con Atomics.add desde varios hilos', async function () {
      this.timeout(30000);
      expect(await incrementSharedCounter(100, 4, 50_000)).to.equal(100 + 4 * 50_000);
    });

    it('debe reproducir el ejemplo del libro con un solo hilo', async function () {
      this.timeout(30000);
      expect(await incrementSharedCounter(100, 1, 50)).to.equal(150);
    });

    it('sin Atomics se pierden incrementos cuando varios hilos compiten', async function () {
      this.timeout(30000);
      if (os.availableParallelism() < 2) this.skip();
      const expected = 4 * 400_000;
      const result = await incrementSharedCounter(0, 4, 400_000, false);
      expect(result).to.be.lessThan(expected);
    });
  });

  describe('child_process con fork', () => {
    it('debe devolver el resultado calculado por el proceso hijo, igual al del hilo principal', async function () {
      this.timeout(30000);
      const result = await runInChildProcess<number>(HEAVY, { numero: 200_000 });
      expect(result).to.be.closeTo(heavyCalc(200_000), 1e-6);
    });

    it('debe rechazar los datos inválidos con el error del hijo', async function () {
      this.timeout(30000);
      const error = await rejection(runInChildProcess(HEAVY, { numero: -5 }));
      expect(error.name).to.equal('RangeError');
      expect(error.message).to.include('numero');
    });

    it('debe devolver el mensaje del hijo cuando no usa el campo resultado', async () => {
      expect(await runInChildProcess(CHILD_MODES, { mode: 'ok', value: 42 })).to.equal(42);
    });

    it('debe propagar el error enviado por el hijo', async () => {
      const error = await rejection(runInChildProcess(CHILD_MODES, { mode: 'error' }));
      expect(error).to.be.instanceOf(Error);
      expect(error.name).to.equal('TypeError');
      expect(error.message).to.equal('fallo en el hijo');
    });

    it('debe vencer por tiempo y terminar el proceso hijo colgado', async () => {
      const started = Date.now();
      const error = await rejection(runInChildProcess(CHILD_MODES, { mode: 'hang' }, { timeoutMs: 300 }));
      expect(error).to.be.instanceOf(ChildTimeoutError);
      expect(Date.now() - started).to.be.below(3000);
    });

    it('debe rechazar con ChildCrashedError cuando el hijo sale sin responder', async () => {
      expect(await rejection(runInChildProcess(CHILD_MODES, { mode: 'crash' }))).to.be.instanceOf(ChildCrashedError);
    });

    it('debe rechazar cuando el script no existe', async () => {
      const error = await rejection(runInChildProcess(path.join(FIXTURES, 'no_existe.js'), { mode: 'ok' }));
      expect(error).to.be.instanceOf(Error);
    });
  });

  describe('configureThreadPool (UV_THREADPOOL_SIZE)', () => {
    it('debe respetar un valor válido ya definido', () => {
      const env: NodeJS.ProcessEnv = { UV_THREADPOOL_SIZE: '16' };
      expect(configureThreadPool(env)).to.equal(16);
      expect(env.UV_THREADPOOL_SIZE).to.equal('16');
    });

    it('debe definir un valor por defecto no menor que 4 ni mayor que el máximo', () => {
      const env: NodeJS.ProcessEnv = {};
      const size = configureThreadPool(env);
      expect(size).to.be.within(MIN_THREADPOOL_SIZE, MAX_THREADPOOL_SIZE);
      expect(env.UV_THREADPOOL_SIZE).to.equal(String(size));
    });

    it('debe reemplazar los valores inválidos o fuera de rango', () => {
      for (const value of ['', 'abc', '0', '-3', '5000', '1.5x']) {
        const env: NodeJS.ProcessEnv = { UV_THREADPOOL_SIZE: value };
        const size = configureThreadPool(env);
        expect(size, value).to.be.within(MIN_THREADPOOL_SIZE, MAX_THREADPOOL_SIZE);
      }
    });

    it('debe permitir un tamaño propio entre 1 y 1024', () => {
      expect(configureThreadPool({ UV_THREADPOOL_SIZE: '1' })).to.equal(1);
      expect(configureThreadPool({ UV_THREADPOOL_SIZE: '1024' })).to.equal(1024);
    });
  });
});
