// tests/unit/create_task_use_case.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { CreateTaskUseCase } from '../../src/use_cases/create_task';
import { ITaskEvents, IProjectReader, IUserReader } from '../../src/domain/ports';
import { ConflictError, NotFoundError, ValidationError } from '../../src/domain/errors';
import { Status } from '../../src/domain/task_types';
import { InMemoryTaskRepository } from '../helpers/in_memory_task_repository';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ACTOR = '33333333-3333-4333-8333-333333333333';

describe('Pruebas con dobles: caso de uso CrearTarea (Clean Architecture)', () => {
  let repository: InMemoryTaskRepository;
  let projectExists: sinon.SinonStub;
  let userExists: sinon.SinonStub;
  let taskCreated: sinon.SinonStub;
  let useCase: CreateTaskUseCase;

  const run = (overrides: object = {}) => useCase.execute({ name: 'Tarea de prueba', projectId: PROJECT, actorId: ACTOR, ...overrides });
  const failure = async (overrides: object = {}): Promise<unknown> => {
    try {
      await run(overrides);
    } catch (error) {
      return error;
    }
    return undefined;
  };

  beforeEach(() => {
    repository = new InMemoryTaskRepository();
    projectExists = sinon.stub().resolves(true);
    userExists = sinon.stub().resolves(true);
    taskCreated = sinon.stub().resolves();
    const projects: IProjectReader = { exists: projectExists };
    const users: IUserReader = { exists: userExists };
    const events: ITaskEvents = { taskCreated };
    useCase = new CreateTaskUseCase(repository, projects, users, events);
  });

  it('debe guardar la tarea en estado inicial y devolverla con su id', async () => {
    const task = await run({ description: 'Detalle' });

    expect(task.id).to.be.a('string');
    expect(task.status).to.equal(Status.NotStarted);
    expect(task.description).to.equal('Detalle');
    expect(repository.size).to.equal(1);
    expect((await repository.findById(task.id as string))?.name).to.equal('Tarea de prueba');
  });

  it('debe notificar una sola vez con la tarea ya guardada y el autor', async () => {
    const task = await run();

    expect(taskCreated.calledOnce).to.equal(true);
    expect(taskCreated.firstCall.args[0].id).to.equal(task.id);
    expect(taskCreated.firstCall.args[1]).to.equal(ACTOR);
  });

  it('debe verificar el proyecto y el usuario asignado', async () => {
    await run({ assignedUserId: USER });
    expect(projectExists.calledOnceWithExactly(PROJECT)).to.equal(true);
    expect(userExists.calledOnceWithExactly(USER)).to.equal(true);
  });

  it('no debe consultar usuarios cuando no hay responsable', async () => {
    await run();
    expect(userExists.called).to.equal(false);
  });

  it('debe lanzar NotFoundError si el proyecto no existe, sin guardar ni notificar', async () => {
    projectExists.resolves(false);
    const error = await failure();

    expect(error).to.be.instanceOf(NotFoundError);
    expect((error as Error).message).to.equal('Proyecto no encontrado');
    expect(repository.size).to.equal(0);
    expect(taskCreated.called).to.equal(false);
  });

  it('debe lanzar NotFoundError si el usuario asignado no existe, sin guardar ni notificar', async () => {
    userExists.resolves(false);
    const error = await failure({ assignedUserId: USER });

    expect(error).to.be.instanceOf(NotFoundError);
    expect((error as Error).message).to.equal('Usuario asignado no encontrado');
    expect(repository.size).to.equal(0);
    expect(taskCreated.called).to.equal(false);
  });

  it('debe validar antes de consultar cualquier dependencia', async () => {
    const error = await failure({ name: 'ab' });

    expect(error).to.be.instanceOf(ValidationError);
    expect(projectExists.called).to.equal(false);
    expect(userExists.called).to.equal(false);
    expect(repository.size).to.equal(0);
  });

  it('debe propagar ConflictError del repositorio sin notificar', async () => {
    await run();
    taskCreated.resetHistory();
    const error = await failure();

    expect(error).to.be.instanceOf(ConflictError);
    expect(repository.size).to.equal(1);
    expect(taskCreated.called).to.equal(false);
  });

  it('debe propagar los errores inesperados de las dependencias', async () => {
    projectExists.rejects(new Error('base de datos caída'));
    expect(((await failure()) as Error).message).to.equal('base de datos caída');
    expect(repository.size).to.equal(0);
  });

  it('debe poder usarse con cualquier implementación de los puertos, también de solo escritura', async () => {
    const saved: string[] = [];
    const writerOnly = { save: async (task: any) => { saved.push(task.name); return task; } };
    const custom = new CreateTaskUseCase(writerOnly, { exists: async () => true }, { exists: async () => true }, { taskCreated: async () => undefined });

    await custom.execute({ name: 'Solo escritura', projectId: PROJECT, actorId: ACTOR });
    expect(saved).to.deep.equal(['Solo escritura']);
  });
});
