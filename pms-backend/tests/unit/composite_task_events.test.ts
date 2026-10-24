// tests/unit/composite_task_events.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { CompositeTaskEvents } from '../../src/adapters/tasks/composite_task_events';
import { Task } from '../../src/domain/task';

const task = Task.create({ name: 'Compuesto', projectId: '11111111-1111-4111-8111-111111111111' });

describe('Pruebas con stubs: oyentes compuestos de eventos de tarea', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('debe avisar a todos los oyentes con la tarea y el autor', async () => {
    const first = sinon.stub().resolves();
    const second = sinon.stub().resolves();
    await new CompositeTaskEvents([{ taskCreated: first }, { taskCreated: second }]).taskCreated(task, 'actor');

    expect(first.calledOnceWithExactly(task, 'actor')).to.equal(true);
    expect(second.calledOnceWithExactly(task, 'actor')).to.equal(true);
  });

  it('debe avisar a los demás aunque uno falle, y no propagar el error', async () => {
    const log = sinon.stub(console, 'error');
    const failing = sinon.stub().rejects(new Error('canal caído'));
    const working = sinon.stub().resolves();

    await new CompositeTaskEvents([{ taskCreated: failing }, { taskCreated: working }]).taskCreated(task, 'actor');

    expect(working.calledOnce).to.equal(true);
    expect(log.calledOnce).to.equal(true);
    expect(String(log.firstCall.args[0])).to.include('canal caído');
  });

  it('debe funcionar sin oyentes', async () => {
    await new CompositeTaskEvents([]).taskCreated(task, 'actor');
  });
});
