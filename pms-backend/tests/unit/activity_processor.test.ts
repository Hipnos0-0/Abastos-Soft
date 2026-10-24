// tests/unit/activity_processor.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { expect } from 'chai';
import { UnrecoverableError } from 'bullmq';
import { ActivityLoggerService } from '../../src/engines/activity_logger_service';
import { processActivityJob } from '../../src/workers/activity_processor';

const TASK = '11111111-1111-4111-8111-111111111111';
const USER = '33333333-3333-4333-8333-333333333333';

describe('Pruebas unitarias: procesador de la cola de actividad', () => {
  let directory: string;
  let service: ActivityLoggerService;

  const rejection = async (job: { name: string; data: unknown }): Promise<any> => {
    try {
      await processActivityJob(job, service);
    } catch (error) {
      return error;
    }
    return undefined;
  };

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-activity-proc-'));
    service = new ActivityLoggerService(path.join(directory, 'db'));
    await service.open();
  });

  afterEach(async () => {
    await service.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('debe registrar el evento de un trabajo logEvent', async () => {
    await processActivityJob({ name: 'logEvent', data: { taskId: TASK, userId: USER, action: 'task.created', details: { a: 1 } } }, service);
    const [event] = await service.getTaskHistory(TASK);
    expect(event).to.include({ action: 'task.created', userId: USER });
    expect(event.details).to.deep.equal({ a: 1 });
  });

  it('debe responder a taskHistory con los eventos más recientes primero', async () => {
    for (const action of ['a', 'b', 'c']) await service.logEvent(TASK, USER, action);
    const result = (await processActivityJob({ name: 'taskHistory', data: { taskId: TASK, limit: 2 } }, service)) as any[];
    expect(result.map((event) => event.action)).to.deep.equal(['c', 'b']);
  });

  it('debe rechazar sin reintentos los eventos con datos inválidos', async () => {
    const invalid: unknown[] = [
      null, 'texto', {}, { taskId: TASK }, { taskId: TASK, userId: USER },
      { taskId: '', userId: USER, action: 'x' }, { taskId: 5, userId: USER, action: 'x' }, { taskId: 'a:b', userId: USER, action: 'x' }
    ];
    for (const data of invalid) {
      const error = await rejection({ name: 'logEvent', data });
      expect(error, JSON.stringify(data)).to.be.instanceOf(UnrecoverableError);
    }
    expect(await service.getTaskHistory(TASK)).to.deep.equal([]);
  });

  it('debe rechazar sin reintentos los trabajos de tipo desconocido', async () => {
    const error = await rejection({ name: 'otraCosa', data: {} });
    expect(error).to.be.instanceOf(UnrecoverableError);
    expect(error.message).to.equal('Tipo de trabajo de actividad desconocido: otraCosa');
  });
});
