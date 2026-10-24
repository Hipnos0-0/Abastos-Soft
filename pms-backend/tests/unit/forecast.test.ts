// tests/unit/forecast.test.ts
import { expect } from 'chai';
import { DAY_MS, MAX_SIMULATIONS, cycleTimesDays, mulberry32, percentile, runForecast, ForecastInput } from '../../src/analytics/forecast';
import { DomainEvent, EVENT_TYPES } from '../../src/events/stream_processor';

const base = (overrides: Partial<ForecastInput> = {}): ForecastInput => ({ samples: [1, 2, 3, 4, 5], remaining: 4, simulations: 5000, parallelism: 1, seed: 42, ...overrides });

let counter = 0;
const T0 = Date.parse('2026-01-01T00:00:00Z');
const at = (days: number) => new Date(T0 + days * DAY_MS);
const event = (eventType: string, aggregateId: string, days: number, payload: any = {}): DomainEvent =>
  ({ eventId: `e${++counter}`, eventType, aggregateId, timestamp: at(days), payload, projectId: 'p' });

describe('Pruebas unitarias: pronóstico Monte Carlo y tiempos de ciclo', () => {
  describe('mulberry32', () => {
    it('debe ser determinista para una misma semilla y distinta entre semillas', () => {
      const a = mulberry32(7);
      const b = mulberry32(7);
      const c = mulberry32(8);
      const first = [a(), a(), a()];
      expect([b(), b(), b()]).to.deep.equal(first);
      expect([c(), c(), c()]).to.not.deep.equal(first);
    });

    it('debe producir valores en [0, 1) distribuidos de forma razonable', () => {
      const random = mulberry32(1);
      let sum = 0;
      for (let i = 0; i < 20000; i++) {
        const value = random();
        expect(value).to.be.at.least(0).and.below(1);
        sum += value;
      }
      expect(sum / 20000).to.be.closeTo(0.5, 0.02);
    });
  });

  describe('percentile', () => {
    const sorted = Float64Array.from([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    it('debe usar el método del rango más cercano', () => {
      expect(percentile(sorted, 0.5)).to.equal(5);
      expect(percentile(sorted, 0.85)).to.equal(9);
      expect(percentile(sorted, 0.95)).to.equal(10);
      expect(percentile(sorted, 1)).to.equal(10);
      expect(percentile(sorted, 0)).to.equal(1);
    });

    it('debe devolver 0 para una lista vacía', () => {
      expect(percentile(new Float64Array(0), 0.5)).to.equal(0);
    });
  });

  describe('runForecast', () => {
    it('debe dar el mismo resultado con la misma semilla y otro con una semilla distinta', () => {
      expect(runForecast(base())).to.deep.equal(runForecast(base()));
      expect(runForecast(base({ seed: 43 }))).to.not.deep.equal(runForecast(base()));
    });

    it('debe devolver una duración fija cuando todas las muestras son iguales', () => {
      const result = runForecast(base({ samples: [2], remaining: 5 }));
      expect(result).to.include({ meanDays: 10, minDays: 10, p50Days: 10, p85Days: 10, p95Days: 10, maxDays: 10, sampleCount: 1 });
    });

    it('debe devolver ceros cuando no quedan tareas', () => {
      expect(runForecast(base({ remaining: 0 }))).to.include({ meanDays: 0, p50Days: 0, p95Days: 0, maxDays: 0 });
    });

    it('debe repartir el trabajo entre el paralelismo', () => {
      const serial = runForecast(base({ samples: [4], remaining: 6, parallelism: 1 }));
      const parallel = runForecast(base({ samples: [4], remaining: 6, parallelism: 3 }));
      expect(serial.p50Days).to.equal(24);
      expect(parallel.p50Days).to.equal(8);
    });

    it('debe mantener el orden de los percentiles y acotar entre el mínimo y el máximo', () => {
      const result = runForecast(base({ samples: [1, 2, 3, 4, 5, 20], remaining: 10, simulations: 20000 }));
      expect(result.minDays).to.be.at.most(result.p50Days);
      expect(result.p50Days).to.be.at.most(result.p85Days);
      expect(result.p85Days).to.be.at.most(result.p95Days);
      expect(result.p95Days).to.be.at.most(result.maxDays);
      expect(result.minDays).to.be.at.least(10);
      expect(result.maxDays).to.be.at.most(200);
    });

    it('debe acercarse a la media teórica con muchas simulaciones', () => {
      const result = runForecast(base({ samples: [1, 3], remaining: 50, simulations: 50000 }));
      expect(result.meanDays).to.be.closeTo(100, 1);
      expect(result.p50Days).to.be.closeTo(100, 2);
    });

    it('debe aceptar muestras de cero días', () => {
      expect(runForecast(base({ samples: [0, 0, 0] })).maxDays).to.equal(0);
    });

    it('debe validar todos los parámetros', () => {
      const invalid: Array<[string, Partial<ForecastInput>]> = [
        ['samples vacío', { samples: [] }],
        ['samples negativo', { samples: [1, -1] }],
        ['samples no finito', { samples: [1, Infinity] }],
        ['samples NaN', { samples: [NaN] }],
        ['remaining negativo', { remaining: -1 }],
        ['remaining decimal', { remaining: 1.5 }],
        ['simulations cero', { simulations: 0 }],
        ['simulations excesivo', { simulations: MAX_SIMULATIONS + 1 }],
        ['simulations decimal', { simulations: 10.5 }],
        ['parallelism menor que 1', { parallelism: 0.5 }],
        ['parallelism NaN', { parallelism: NaN }],
        ['seed negativa', { seed: -1 }],
        ['seed decimal', { seed: 1.5 }],
        ['trabajo desproporcionado', { simulations: MAX_SIMULATIONS, remaining: 1000 }]
      ];
      for (const [label, overrides] of invalid) {
        expect(() => runForecast(base(overrides)), label).to.throw(RangeError);
      }
      expect(() => runForecast(null as any)).to.throw(RangeError);
    });
  });

  describe('cycleTimesDays', () => {
    it('debe medir desde que se inicia la tarea hasta que se completa', () => {
      const days = cycleTimesDays([
        event(EVENT_TYPES.taskCreated, 't1', 0),
        event(EVENT_TYPES.taskStatusChanged, 't1', 2, { oldStatus: 'Not-Started', newStatus: 'In-Progress' }),
        event(EVENT_TYPES.taskStatusChanged, 't1', 5, { oldStatus: 'In-Progress', newStatus: 'Completed' }),
        event(EVENT_TYPES.taskCompleted, 't1', 5)
      ]);
      expect(days).to.deep.equal([3]);
    });

    it('debe medir desde la creación si la tarea nunca pasó por En progreso', () => {
      expect(cycleTimesDays([event(EVENT_TYPES.taskCreated, 't1', 1), event(EVENT_TYPES.taskCompleted, 't1', 4)])).to.deep.equal([3]);
    });

    it('debe ignorar las tareas sin completar y las eliminadas sin completar', () => {
      const days = cycleTimesDays([
        event(EVENT_TYPES.taskCreated, 'abierta', 0),
        event(EVENT_TYPES.taskCreated, 'borrada', 0), event(EVENT_TYPES.taskDeleted, 'borrada', 3)
      ]);
      expect(days).to.deep.equal([]);
    });

    it('debe usar la última finalización cuando la tarea se reabre y se completa de nuevo', () => {
      const days = cycleTimesDays([
        event(EVENT_TYPES.taskCreated, 't1', 0),
        event(EVENT_TYPES.taskCompleted, 't1', 2),
        event(EVENT_TYPES.taskCompleted, 't1', 6)
      ]);
      expect(days).to.deep.equal([6]);
    });

    it('debe usar solo el primer inicio y no devolver duraciones negativas', () => {
      const days = cycleTimesDays([
        event(EVENT_TYPES.taskStatusChanged, 't1', 3, { newStatus: 'In-Progress' }),
        event(EVENT_TYPES.taskStatusChanged, 't1', 4, { newStatus: 'In-Progress' }),
        event(EVENT_TYPES.taskCompleted, 't1', 1)
      ]);
      expect(days).to.deep.equal([0]);
    });

    it('debe mantener cada tarea por separado y aceptar un flujo vacío', () => {
      const days = cycleTimesDays([
        event(EVENT_TYPES.taskCreated, 'a', 0), event(EVENT_TYPES.taskCompleted, 'a', 1),
        event(EVENT_TYPES.taskCreated, 'b', 0), event(EVENT_TYPES.taskCompleted, 'b', 5)
      ]);
      expect(days.sort()).to.deep.equal([1, 5]);
      expect(cycleTimesDays([])).to.deep.equal([]);
    });
  });
});
