// tests/unit/activity_logger_service.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { expect } from 'chai';
import { ActivityLoggerService } from '../../src/engines/activity_logger_service';

const TASK = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = '33333333-3333-4333-8333-333333333333';

describe('Pruebas unitarias: registro de actividad con LevelDB (LSM-Tree)', () => {
  let directory: string;
  let service: ActivityLoggerService;

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-activity-'));
    service = new ActivityLoggerService(path.join(directory, 'db'));
    await service.open();
  });

  afterEach(async () => {
    await service.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('debe guardar el evento como objeto, no como texto doblemente codificado', async () => {
    await service.logEvent(TASK, USER, 'task.created', { name: 'Tarea' });
    const [event] = await service.getTaskHistory(TASK);

    expect(event).to.be.an('object');
    expect(event).to.include({ taskId: TASK, userId: USER, action: 'task.created' });
    expect(event.details).to.deep.equal({ name: 'Tarea' });
    expect(new Date(event.timestamp).toISOString()).to.equal(event.timestamp);
  });

  it('no debe incluir details cuando no se envían', async () => {
    await service.logEvent(TASK, USER, 'task.deleted');
    expect((await service.getTaskHistory(TASK))[0]).to.not.have.property('details');
  });

  it('debe devolver una lista vacía para tareas sin eventos', async () => {
    expect(await service.getTaskHistory(TASK)).to.deep.equal([]);
  });

  it('debe devolver solo los eventos de la tarea pedida, sin mezclar prefijos parecidos', async () => {
    await service.logEvent('abc', USER, 'a');
    await service.logEvent('abcd', USER, 'b');
    await service.logEvent(OTHER, USER, 'c');

    expect((await service.getTaskHistory('abc')).map((event) => event.action)).to.deep.equal(['a']);
    expect((await service.getTaskHistory('abcd')).map((event) => event.action)).to.deep.equal(['b']);
  });

  it('no debe perder eventos escritos en el mismo milisegundo', async () => {
    const total = 200;
    await Promise.all(Array.from({ length: total }, (_, index) => service.logEvent(TASK, USER, `accion-${String(index).padStart(3, '0')}`)));
    const events = await service.getTaskHistory(TASK);

    expect(events).to.have.lengthOf(total);
    expect(new Set(events.map((event) => event.action)).size).to.equal(total);
  });

  it('debe conservar el orden de llegada en escrituras secuenciales, incluso en el mismo milisegundo', async () => {
    for (let index = 0; index < 60; index++) await service.logEvent(TASK, USER, `paso-${String(index).padStart(2, '0')}`);
    const actions = (await service.getTaskHistory(TASK)).map((event) => event.action);
    expect(actions).to.deep.equal([...actions].sort());
    expect(actions).to.have.lengthOf(60);
  });

  it('debe devolver los más recientes primero y respetar el límite', async () => {
    for (const action of ['uno', 'dos', 'tres', 'cuatro']) await service.logEvent(TASK, USER, action);

    expect((await service.getTaskHistory(TASK, { newestFirst: true })).map((event) => event.action)).to.deep.equal(['cuatro', 'tres', 'dos', 'uno']);
    expect((await service.getTaskHistory(TASK, { newestFirst: true, limit: 2 })).map((event) => event.action)).to.deep.equal(['cuatro', 'tres']);
    expect((await service.getTaskHistory(TASK, { limit: 2 })).map((event) => event.action)).to.deep.equal(['uno', 'dos']);
  });

  it('debe rechazar ids vacíos o con dos puntos al escribir y devolver vacío al leer', async () => {
    for (const bad of ['', 'a:b']) {
      let message = '';
      try {
        await service.logEvent(bad, USER, 'x');
      } catch (error: any) {
        message = error.message;
      }
      expect(message, bad).to.equal('taskId inválido para el registro de actividad');
      expect(await service.getTaskHistory(bad)).to.deep.equal([]);
    }
  });

  it('debe conservar los eventos al cerrar y reabrir la base', async () => {
    await service.logEvent(TASK, USER, 'persistente');
    await service.close();

    service = new ActivityLoggerService(path.join(directory, 'db'));
    await service.open();
    expect((await service.getTaskHistory(TASK)).map((event) => event.action)).to.deep.equal(['persistente']);
  });

  it('debe impedir que dos instancias abran la misma base a la vez', async () => {
    const second = new ActivityLoggerService(path.join(directory, 'db'));
    let failed = false;
    try {
      await second.open();
    } catch {
      failed = true;
    } finally {
      await second.close().catch(() => undefined);
    }
    expect(failed).to.equal(true);
  });
});
