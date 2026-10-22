// tests/unit/task_domain.test.ts
import { expect } from 'chai';
import { Task, TaskProps } from '../../src/domain/task';
import { ValidationError } from '../../src/domain/errors';
import { Priority, Status } from '../../src/domain/task_types';

const PROJECT = '11111111-1111-4111-8111-111111111111';

const problemsOf = (build: () => Task): string[] => {
  try {
    build();
  } catch (error) {
    if (error instanceof ValidationError) return error.problems;
    throw error;
  }
  return [];
};

describe('Pruebas unitarias: entidad de dominio Task', () => {
  describe('create', () => {
    it('debe crear una tarea con los valores por defecto del negocio', () => {
      const task = Task.create({ name: 'Diseñar API', projectId: PROJECT });

      expect(task.id).to.equal(null);
      expect(task.name).to.equal('Diseñar API');
      expect(task.status).to.equal(Status.NotStarted);
      expect(task.priority).to.equal(Priority.Medium);
      expect(task.description).to.equal(null);
      expect(task.assignedUserId).to.equal(null);
      expect(task.actualStart).to.equal(null);
      expect(task.actualEnd).to.equal(null);
    });

    it('debe recortar los espacios del nombre', () => {
      expect(Task.create({ name: '   Con espacios  ', projectId: PROJECT }).name).to.equal('Con espacios');
    });

    it('debe aceptar nombres de exactamente 3 y 30 caracteres', () => {
      expect(problemsOf(() => Task.create({ name: 'abc', projectId: PROJECT }))).to.deep.equal([]);
      expect(problemsOf(() => Task.create({ name: 'x'.repeat(30), projectId: PROJECT }))).to.deep.equal([]);
    });

    it('debe rechazar nombres demasiado cortos, demasiado largos, vacíos o solo espacios', () => {
      for (const name of ['ab', 'x'.repeat(31), '', '    ']) {
        expect(problemsOf(() => Task.create({ name, projectId: PROJECT })), name).to.deep.equal(['El nombre debe contener entre 3 y 30 caracteres']);
      }
    });

    it('debe rechazar un nombre que no es texto sin lanzar un error de tipo', () => {
      expect(problemsOf(() => Task.create({ name: undefined as any, projectId: PROJECT }))).to.have.lengthOf(1);
    });

    it('debe exigir un proyecto', () => {
      expect(problemsOf(() => Task.create({ name: 'Sin proyecto', projectId: '' }))).to.deep.equal(['La tarea debe estar asociada a un proyecto']);
    });

    it('debe limitar la descripción a 500 caracteres', () => {
      expect(problemsOf(() => Task.create({ name: 'Descripción', projectId: PROJECT, description: 'd'.repeat(500) }))).to.deep.equal([]);
      expect(problemsOf(() => Task.create({ name: 'Descripción', projectId: PROJECT, description: 'd'.repeat(501) })))
        .to.deep.equal(['La descripción supera el límite de 500 caracteres']);
    });

    it('debe exigir que el fin estimado sea posterior al inicio', () => {
      const start = new Date('2030-01-01T00:00:00Z');
      const message = ['La fecha estimada de fin debe ser posterior a la de inicio'];

      expect(problemsOf(() => Task.create({ name: 'Fechas', projectId: PROJECT, estimatedStart: start, estimatedEnd: new Date(start) }))).to.deep.equal(message);
      expect(problemsOf(() => Task.create({ name: 'Fechas', projectId: PROJECT, estimatedStart: start, estimatedEnd: new Date('2029-12-31T00:00:00Z') }))).to.deep.equal(message);
      expect(problemsOf(() => Task.create({ name: 'Fechas', projectId: PROJECT, estimatedStart: start, estimatedEnd: new Date('2030-01-02T00:00:00Z') }))).to.deep.equal([]);
    });

    it('debe aceptar una sola fecha estimada', () => {
      expect(problemsOf(() => Task.create({ name: 'Solo fin', projectId: PROJECT, estimatedEnd: new Date('2030-01-01T00:00:00Z') }))).to.deep.equal([]);
    });

    it('debe rechazar fechas inválidas sin compararlas', () => {
      const problems = problemsOf(() => Task.create({ name: 'Mala fecha', projectId: PROJECT, estimatedStart: new Date('no es fecha'), estimatedEnd: new Date('2030-01-01T00:00:00Z') }));
      expect(problems).to.deep.equal(['La fecha estimada de inicio no es válida']);
    });

    it('debe rechazar prioridades desconocidas', () => {
      expect(problemsOf(() => Task.create({ name: 'Prioridad', projectId: PROJECT, priority: 'Urgente' as any }))).to.deep.equal(['Prioridad no válida']);
    });

    it('debe permitir el estado inicial explícito y rechazar cualquier otro', () => {
      expect(problemsOf(() => Task.create({ name: 'Estado ok', projectId: PROJECT, status: Status.NotStarted }))).to.deep.equal([]);
      expect(problemsOf(() => Task.create({ name: 'Estado mal', projectId: PROJECT, status: Status.Completed })))
        .to.deep.equal(['Una tarea nueva debe iniciar en Not-Started']);
    });

    it('debe reunir todos los problemas en un solo error', () => {
      let error: ValidationError | undefined;
      try {
        Task.create({ name: 'a', projectId: '', priority: 'X' as any });
      } catch (caught) {
        error = caught as ValidationError;
      }
      expect(error?.problems).to.have.lengthOf(3);
      expect(error?.message).to.equal(error?.problems.join('; '));
      expect(error?.name).to.equal('ValidationError');
    });
  });

  describe('restore y snapshot', () => {
    const props: TaskProps = {
      id: 't1', name: 'x', description: null, projectId: PROJECT, assignedUserId: null, estimatedStart: null, estimatedEnd: null,
      actualStart: null, actualEnd: null, priority: Priority.Low, status: Status.Completed, createdAt: new Date(), updatedAt: new Date()
    };

    it('debe reconstruir una tarea ya guardada sin volver a validarla', () => {
      const task = Task.restore(props);
      expect(task.id).to.equal('t1');
      expect(task.name).to.equal('x');
      expect(task.status).to.equal(Status.Completed);
    });

    it('debe devolver copias del estado: modificar el snapshot no altera la tarea', () => {
      const task = Task.restore(props);
      task.snapshot().name = 'cambiado';
      expect(task.name).to.equal('x');
    });

    it('no debe depender del objeto de entrada', () => {
      const input = { ...props };
      const task = Task.restore(input);
      input.name = 'mutado';
      expect(task.name).to.equal('x');
    });
  });
});
