// tests/unit/stream_processor.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import {
  DomainEvent, EVENT_TYPES, EventStore, EventValidationError, MAX_WINDOWS, ProjectAnalyticsProjector,
  countByTumblingWindow, deepFreeze, reconstructTaskState, replay
} from '../../src/events/stream_processor';

let counter = 0;
const at = (iso: string) => new Date(iso);
const event = (eventType: string, aggregateId: string, payload: any = {}, overrides: Partial<DomainEvent> = {}): DomainEvent => ({
  eventId: `evt-${++counter}`, eventType, aggregateId, timestamp: at('2026-10-22T10:00:00.000Z'), payload, projectId: 'prj-1', ...overrides
});
const created = (task: string, status = 'Not-Started', projectId = 'prj-1') =>
  event(EVENT_TYPES.taskCreated, task, { title: `Tarea ${task}`, projectId, assignedUserId: null, status }, { projectId });
const changed = (task: string, from: string, to: string, projectId = 'prj-1') =>
  event(EVENT_TYPES.taskStatusChanged, task, { oldStatus: from, newStatus: to }, { projectId });

describe('Pruebas unitarias: flujo de eventos, Event Store y proyección CQRS', () => {
  describe('EventStore', () => {
    it('debe guardar los eventos en orden y devolver el flujo de cada agregado', () => {
      const store = new EventStore();
      store.appendEvent(created('t1'));
      store.appendEvent(created('t2'));
      store.appendEvent(changed('t1', 'Not-Started', 'In-Progress'));

      expect(store.size).to.equal(3);
      expect(store.getEventStream('t1').map((item) => item.eventType)).to.deep.equal(['TaskCreated', 'TaskStatusChanged']);
      expect(store.getEventStream('t2')).to.have.lengthOf(1);
      expect(store.getEventStream('nada')).to.deep.equal([]);
    });

    it('debe notificar a los suscriptores con el evento almacenado', () => {
      const store = new EventStore();
      const seen: string[] = [];
      store.on('eventPublished', (item: DomainEvent) => seen.push(item.eventId));
      const first = created('t1');
      store.appendEvent(first);
      expect(seen).to.deep.equal([first.eventId]);
    });

    it('debe hacer los eventos inmutables, también su contenido anidado', () => {
      const store = new EventStore();
      store.appendEvent(created('t1'));
      const [stored] = store.getEventStream('t1');

      expect(Object.isFrozen(stored)).to.equal(true);
      expect(() => { (stored as any).eventType = 'Otro'; }).to.throw(TypeError);
      expect(() => { stored.payload.title = 'Cambiado'; }).to.throw(TypeError);
      expect(stored.payload.title).to.equal('Tarea t1');
    });

    it('no debe congelar ni verse afectado por el objeto original del llamador', () => {
      const store = new EventStore();
      const original = created('t1');
      store.appendEvent(original);

      expect(Object.isFrozen(original)).to.equal(false);
      original.payload.title = 'mutado después';
      original.timestamp.setFullYear(1999);
      const [stored] = store.getEventStream('t1');
      expect(stored.payload.title).to.equal('Tarea t1');
      expect(stored.timestamp.getFullYear()).to.equal(2026);
    });

    it('debe ignorar un evento repetido (mismo eventId) y devolver false', () => {
      const store = new EventStore();
      const original = created('t1');
      expect(store.appendEvent(original)).to.equal(true);
      expect(store.appendEvent({ ...original })).to.equal(false);
      expect(store.size).to.equal(1);
    });

    it('debe rechazar eventos incompletos o con fecha inválida sin guardarlos', () => {
      const store = new EventStore();
      const invalid: any[] = [
        null, {}, { ...created('t1'), eventId: '' }, { ...created('t1'), eventType: undefined }, { ...created('t1'), aggregateId: 5 },
        { ...created('t1'), timestamp: 'ayer' }, { ...created('t1'), timestamp: new Date('no') }
      ];
      for (const item of invalid) {
        expect(() => store.appendEvent(item)).to.throw(EventValidationError);
      }
      expect(store.size).to.equal(0);
    });

    it('debe aislar los errores de un suscriptor: el evento queda guardado y los demás reciben el aviso', () => {
      const store = new EventStore();
      const errors: Error[] = [];
      const healthy = sinon.stub();
      store.on('listenerError', (error: Error) => errors.push(error));
      store.on('eventPublished', () => { throw new Error('proyector roto'); });
      store.on('eventPublished', healthy);

      expect(store.appendEvent(created('t1'))).to.equal(true);
      expect(store.size).to.equal(1);
      expect(healthy.calledOnce).to.equal(true);
      expect(errors.map((error) => error.message)).to.deep.equal(['proyector roto']);
    });

    it('debe reportar también los suscriptores asíncronos que fallan', async () => {
      const store = new EventStore();
      const errors: Error[] = [];
      store.on('listenerError', (error: Error) => errors.push(error));
      store.on('eventPublished', async () => { throw new Error('fallo asíncrono'); });

      store.appendEvent(created('t1'));
      await new Promise((resolve) => setImmediate(resolve));
      expect(errors.map((error) => error.message)).to.deep.equal(['fallo asíncrono']);
    });

    it('deepFreeze debe tolerar valores primitivos, nulos y fechas', () => {
      expect(deepFreeze(5)).to.equal(5);
      expect(deepFreeze(null)).to.equal(null);
      const date = new Date();
      expect(deepFreeze({ date, list: [{ a: 1 }] }).list[0]).to.be.frozen;
    });
  });

  describe('ProjectAnalyticsProjector', () => {
    const project = (events: DomainEvent[], projectId?: string) => {
      const projector = new ProjectAnalyticsProjector();
      replay(events, projector);
      return projector.getMetrics(projectId);
    };

    it('debe devolver ceros sin eventos', () => {
      expect(project([])).to.deep.equal({ activeTasks: 0, completedTasks: 0, totalProcessed: 0, notStartedTasks: 0, inProgressTasks: 0 });
    });

    it('debe reproducir el ejemplo del libro: crear y completar una tarea', () => {
      const metrics = project([created('task-101'), changed('task-101', 'In-Progress', 'Completed'), event(EVENT_TYPES.taskCompleted, 'task-101')]);
      expect(metrics).to.include({ activeTasks: 0, completedTasks: 1, totalProcessed: 1 });
    });

    it('debe contar por estado y tratar las tareas abiertas como activas', () => {
      const metrics = project([
        created('a'), created('b'), created('c'), created('d', 'In-Progress'),
        changed('b', 'Not-Started', 'In-Progress'), changed('c', 'Not-Started', 'In-Progress'), changed('c', 'In-Progress', 'Completed')
      ]);
      expect(metrics).to.deep.equal({ activeTasks: 3, completedTasks: 1, totalProcessed: 4, notStartedTasks: 1, inProgressTasks: 2 });
    });

    it('debe ser idempotente: un evento repetido no se cuenta dos veces', () => {
      const projector = new ProjectAnalyticsProjector();
      const first = created('t1');
      expect(projector.handleEvent(first)).to.equal(true);
      expect(projector.handleEvent({ ...first })).to.equal(false);
      expect(projector.getMetrics().totalProcessed).to.equal(1);
    });

    it('debe reabrir una tarea completada sin desajustar los contadores', () => {
      const metrics = project([created('t1'), changed('t1', 'Not-Started', 'Completed'), changed('t1', 'Completed', 'In-Progress')]);
      expect(metrics).to.include({ completedTasks: 0, inProgressTasks: 1, activeTasks: 1 });
    });

    it('debe descontar las tareas eliminadas', () => {
      const metrics = project([created('t1'), created('t2'), event(EVENT_TYPES.taskDeleted, 't1', { status: 'Not-Started' })]);
      expect(metrics.totalProcessed).to.equal(1);
    });

    it('debe separar las métricas por proyecto y seguir a las tareas que se mueven', () => {
      const events = [
        created('t1', 'Not-Started', 'A'), created('t2', 'In-Progress', 'A'), created('t3', 'Not-Started', 'B'),
        event(EVENT_TYPES.taskMoved, 't2', { fromProjectId: 'A', toProjectId: 'B' }, { projectId: 'B' })
      ];
      expect(project(events, 'A')).to.include({ totalProcessed: 1, notStartedTasks: 1 });
      expect(project(events, 'B')).to.include({ totalProcessed: 2, inProgressTasks: 1 });
      expect(project(events).totalProcessed).to.equal(3);
      expect(project(events, 'inexistente').totalProcessed).to.equal(0);
    });

    it('debe tolerar eventos de tareas desconocidas, estados inválidos y tipos ajenos', () => {
      const metrics = project([
        changed('fantasma', 'Not-Started', 'Completed'),
        changed('t1', 'a', 'Estado raro'),
        event('OtroTipo', 't2'),
        event(EVENT_TYPES.taskAssigned, 't3', { oldUserId: null, newUserId: 'u' }),
        event(EVENT_TYPES.taskUpdated, 't4', { title: 'x' })
      ]);
      expect(metrics.completedTasks).to.equal(1);
      expect(metrics.totalProcessed).to.equal(1);
    });

    it('debe poder aplicar el flujo en bloques con el mismo resultado que de una vez', () => {
      const events = [created('t1'), created('t2'), changed('t1', 'Not-Started', 'In-Progress'), changed('t1', 'In-Progress', 'Completed')];
      const incremental = new ProjectAnalyticsProjector();
      replay(events.slice(0, 2), incremental);
      replay(events.slice(1), incremental);
      expect(incremental.getMetrics()).to.deep.equal(project(events));
    });
  });

  describe('reconstructTaskState (viaje en el tiempo)', () => {
    it('debe derivar el estado actual reproduciendo los eventos', () => {
      const state = reconstructTaskState([
        created('t1'),
        event(EVENT_TYPES.taskAssigned, 't1', { oldUserId: null, newUserId: 'u1' }),
        changed('t1', 'Not-Started', 'In-Progress'),
        event(EVENT_TYPES.taskUpdated, 't1', { title: 'Nuevo nombre' }),
        event(EVENT_TYPES.taskMoved, 't1', { fromProjectId: 'prj-1', toProjectId: 'prj-2' })
      ]);

      expect(state).to.include({ exists: true, deleted: false, title: 'Nuevo nombre', projectId: 'prj-2', status: 'In-Progress', assignedUserId: 'u1', version: 5 });
    });

    it('debe calcular el estado en un instante anterior usando solo los eventos hasta esa fecha', () => {
      const events = [
        created('t1'),
        event(EVENT_TYPES.taskStatusChanged, 't1', { oldStatus: 'Not-Started', newStatus: 'In-Progress' }, { timestamp: at('2026-10-22T11:00:00Z') }),
        event(EVENT_TYPES.taskStatusChanged, 't1', { oldStatus: 'In-Progress', newStatus: 'Completed' }, { timestamp: at('2026-10-22T12:00:00Z') })
      ];
      const upTo = (iso: string) => reconstructTaskState(events.filter((item) => item.timestamp <= at(iso)));

      expect(upTo('2026-10-22T10:30:00Z').status).to.equal('Not-Started');
      expect(upTo('2026-10-22T11:30:00Z').status).to.equal('In-Progress');
      expect(upTo('2026-10-22T13:00:00Z').status).to.equal('Completed');
    });

    it('debe marcar una tarea eliminada y no existente aún antes de su creación', () => {
      expect(reconstructTaskState([created('t1'), event(EVENT_TYPES.taskDeleted, 't1')])).to.include({ exists: false, deleted: true, version: 2 });
      expect(reconstructTaskState([])).to.include({ exists: false, deleted: false, version: 0, status: null, lastEventAt: null });
    });

    it('debe ignorar los eventos desconocidos sin contarlos en la versión', () => {
      expect(reconstructTaskState([created('t1'), event('Raro', 't1')]).version).to.equal(1);
    });
  });

  describe('countByTumblingWindow', () => {
    const stamped = (type: string, iso: string) => event(type, 't', {}, { timestamp: at(iso) });
    const MINUTE = 60_000;

    it('debe agrupar los eventos en ventanas fijas y disjuntas por tipo', () => {
      const result = countByTumblingWindow([
        stamped('TaskCreated', '2026-10-22T10:00:10Z'), stamped('TaskCreated', '2026-10-22T10:04:59Z'),
        stamped('TaskCompleted', '2026-10-22T10:05:00Z'), stamped('TaskCreated', '2026-10-22T10:05:30Z')
      ], 5 * MINUTE, ['TaskCreated', 'TaskCompleted']);

      expect(result).to.deep.equal([
        { start: '2026-10-22T10:00:00.000Z', end: '2026-10-22T10:05:00.000Z', counts: { TaskCreated: 2, TaskCompleted: 0 } },
        { start: '2026-10-22T10:05:00.000Z', end: '2026-10-22T10:10:00.000Z', counts: { TaskCreated: 1, TaskCompleted: 1 } }
      ]);
    });

    it('debe incluir las ventanas vacías intermedias', () => {
      const result = countByTumblingWindow([stamped('TaskCreated', '2026-10-22T10:00:00Z'), stamped('TaskCreated', '2026-10-22T10:20:00Z')], 5 * MINUTE, ['TaskCreated']);
      expect(result.map((window) => window.counts.TaskCreated)).to.deep.equal([1, 0, 0, 0, 1]);
    });

    it('debe ignorar los tipos no pedidos y devolver vacío sin eventos', () => {
      expect(countByTumblingWindow([stamped('Otro', '2026-10-22T10:00:00Z')], MINUTE, ['TaskCreated'])).to.deep.equal([]);
      expect(countByTumblingWindow([], MINUTE, ['TaskCreated'])).to.deep.equal([]);
    });

    it('debe validar el tamaño de ventana y limitar el número de ventanas', () => {
      for (const size of [0, -1, 1.5, NaN]) {
        expect(() => countByTumblingWindow([], size, ['TaskCreated']), String(size)).to.throw(RangeError);
      }
      const far = [stamped('TaskCreated', '2020-01-01T00:00:00Z'), stamped('TaskCreated', '2026-01-01T00:00:00Z')];
      expect(() => countByTumblingWindow(far, MINUTE, ['TaskCreated'])).to.throw(RangeError, String(MAX_WINDOWS));
    });
  });
});
