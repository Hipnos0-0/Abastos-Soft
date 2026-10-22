// tests/contract/task_repository_contract.ts
import { expect } from 'chai';
import { ITaskRepository } from '../../src/domain/ports';
import { Task } from '../../src/domain/task';
import { ConflictError } from '../../src/domain/errors';
import { Priority, Status } from '../../src/domain/task_types';

export interface RepositoryHarness {
  repository: ITaskRepository;
  projectId: string;
  otherProjectId: string;
  userId: string;
}

export const taskRepositoryContract = (describeName: string, setup: () => Promise<RepositoryHarness>): void => {
  describe(`Contrato de ITaskRepository: ${describeName}`, () => {
    let harness: RepositoryHarness;
    let counter = 0;
    const draft = (extra: object = {}) => Task.create({ name: `Contrato ${describeName.slice(0, 6)} ${++counter}`, projectId: harness.projectId, ...extra });

    before(async () => {
      harness = await setup();
    });

    it('debe asignar un id y las fechas de auditoría al guardar una tarea nueva', async () => {
      const saved = await harness.repository.save(draft());
      expect(saved.id).to.be.a('string');
      expect(saved.createdAt).to.be.instanceOf(Date);
      expect(saved.updatedAt).to.be.instanceOf(Date);
    });

    it('debe conservar todos los datos de la tarea', async () => {
      const start = new Date('2030-01-01T10:00:00.000Z');
      const end = new Date('2030-02-01T10:00:00.000Z');
      const saved = await harness.repository.save(draft({
        description: 'Con detalle', assignedUserId: harness.userId, estimatedStart: start, estimatedEnd: end, priority: Priority.High
      }));
      const found = (await harness.repository.findById(saved.id as string)) as Task;

      expect(found.name).to.equal(saved.name);
      expect(found.description).to.equal('Con detalle');
      expect(found.projectId).to.equal(harness.projectId);
      expect(found.assignedUserId).to.equal(harness.userId);
      expect(found.estimatedStart?.toISOString()).to.equal(start.toISOString());
      expect(found.estimatedEnd?.toISOString()).to.equal(end.toISOString());
      expect(found.priority).to.equal(Priority.High);
      expect(found.status).to.equal(Status.NotStarted);
      expect(found.actualStart).to.equal(null);
    });

    it('debe devolver null cuando la tarea no existe o el id no es válido', async () => {
      expect(await harness.repository.findById('99999999-9999-4999-8999-999999999999')).to.equal(null);
      expect(await harness.repository.findById('abc')).to.equal(null);
    });

    it('debe actualizar la tarea cuando se guarda con un id existente, sin duplicarla', async () => {
      const saved = await harness.repository.save(draft());
      const before = (await harness.repository.findByProjectId(harness.projectId)).length;
      const changed = Task.restore({ ...saved.snapshot(), description: 'Actualizada', priority: Priority.Low });

      await harness.repository.save(changed);
      const found = (await harness.repository.findById(saved.id as string)) as Task;

      expect(found.description).to.equal('Actualizada');
      expect(found.priority).to.equal(Priority.Low);
      expect((await harness.repository.findByProjectId(harness.projectId)).length).to.equal(before);
    });

    it('debe lanzar ConflictError cuando el nombre ya existe', async () => {
      const first = await harness.repository.save(draft());
      let error: unknown;
      try {
        await harness.repository.save(Task.create({ name: first.name, projectId: harness.projectId }));
      } catch (caught) {
        error = caught;
      }
      expect(error).to.be.instanceOf(ConflictError);
    });

    it('debe lanzar ConflictError al renombrar una tarea con el nombre de otra', async () => {
      const first = await harness.repository.save(draft());
      const second = await harness.repository.save(draft());
      let error: unknown;
      try {
        await harness.repository.save(Task.restore({ ...second.snapshot(), name: first.name }));
      } catch (caught) {
        error = caught;
      }
      expect(error).to.be.instanceOf(ConflictError);
    });

    it('debe listar solo las tareas del proyecto pedido, de la más antigua a la más reciente', async () => {
      const a = await harness.repository.save(draft());
      const other = await harness.repository.save(Task.create({ name: `Otro proyecto ${++counter}`, projectId: harness.otherProjectId }));
      const b = await harness.repository.save(draft());

      const ids = (await harness.repository.findByProjectId(harness.projectId)).map((task) => task.id);
      expect(ids).to.include.members([a.id, b.id]);
      expect(ids).to.not.include(other.id);
      expect(ids.indexOf(a.id)).to.be.lessThan(ids.indexOf(b.id));
      expect(await harness.repository.findByProjectId('abc')).to.deep.equal([]);
    });

    it('debe devolver objetos independientes del almacenamiento', async () => {
      const saved = await harness.repository.save(draft());
      const first = (await harness.repository.findById(saved.id as string)) as Task;
      const second = (await harness.repository.findById(saved.id as string)) as Task;

      expect(first).to.not.equal(second);
      first.snapshot().name = 'mutado desde fuera';
      expect(((await harness.repository.findById(saved.id as string)) as Task).name).to.equal(saved.name);
    });
  });
};
