// tests/unit/task_state.test.ts
import { expect } from 'chai';
import { InvalidTransitionError, TaskDates, TaskStateMachine } from '../../src/domain/task_state';
import { Status } from '../../src/components/tasks/tasks_entity';

const NOW = new Date('2026-10-22T12:00:00.000Z');
const EARLIER = new Date('2026-10-01T08:00:00.000Z');
const none: TaskDates = { actual_start_time: null, actual_end_time: null };

describe('Pruebas unitarias: máquina de estados de tareas (State)', () => {
  describe('transiciones permitidas', () => {
    it('debe empezar siempre en No iniciada', () => {
      expect(TaskStateMachine.initialStatus()).to.equal(Status.NotStarted);
    });

    it('debe definir los destinos válidos de cada estado', () => {
      expect(TaskStateMachine.allowedTransitions(Status.NotStarted)).to.deep.equal([Status.InProgress]);
      expect(TaskStateMachine.allowedTransitions(Status.InProgress)).to.have.members([Status.NotStarted, Status.Completed]);
      expect(TaskStateMachine.allowedTransitions(Status.Completed)).to.deep.equal([Status.InProgress]);
    });

    it('debe entregar una copia de la lista para que nadie altere las reglas', () => {
      TaskStateMachine.allowedTransitions(Status.NotStarted).push(Status.Completed);
      expect(TaskStateMachine.canTransition(Status.NotStarted, Status.Completed)).to.equal(false);
    });

    it('debe permitir quedarse en el mismo estado', () => {
      for (const status of Object.values(Status)) {
        expect(TaskStateMachine.canTransition(status, status), status).to.equal(true);
      }
    });

    it('debe prohibir saltarse estados', () => {
      expect(TaskStateMachine.canTransition(Status.NotStarted, Status.Completed)).to.equal(false);
      expect(TaskStateMachine.canTransition(Status.Completed, Status.NotStarted)).to.equal(false);
    });

    it('debe permitir reabrir una tarea completada pasándola a En progreso', () => {
      expect(TaskStateMachine.canTransition(Status.Completed, Status.InProgress)).to.equal(true);
    });
  });

  describe('assertTransition', () => {
    it('debe lanzar InvalidTransitionError con los estados y las opciones válidas', () => {
      let error: any;
      try {
        TaskStateMachine.assertTransition(Status.Completed, Status.NotStarted);
      } catch (caught) {
        error = caught;
      }

      expect(error).to.be.instanceOf(InvalidTransitionError);
      expect(error.from).to.equal(Status.Completed);
      expect(error.to).to.equal(Status.NotStarted);
      expect(error.allowed).to.deep.equal([Status.InProgress]);
      expect(error.message).to.equal('Transición no permitida: Completed → Not-Started. Desde Completed solo se puede pasar a: In-Progress');
    });

    it('no debe lanzar nada para una transición válida', () => {
      TaskStateMachine.assertTransition(Status.NotStarted, Status.InProgress);
    });
  });

  describe('transition y fechas reales', () => {
    it('al iniciar debe registrar la fecha real de inicio', () => {
      const result = TaskStateMachine.transition(Status.NotStarted, Status.InProgress, none, NOW);
      expect(result).to.deep.equal({ status: Status.InProgress, dates: { actual_start_time: NOW, actual_end_time: null }, changed: true });
    });

    it('al completar debe registrar el fin y conservar el inicio ya registrado', () => {
      const result = TaskStateMachine.transition(Status.InProgress, Status.Completed, { actual_start_time: EARLIER, actual_end_time: null }, NOW);
      expect(result.dates).to.deep.equal({ actual_start_time: EARLIER, actual_end_time: NOW });
    });

    it('al completar sin inicio registrado debe usar la fecha actual como inicio', () => {
      const result = TaskStateMachine.transition(Status.InProgress, Status.Completed, none, NOW);
      expect(result.dates).to.deep.equal({ actual_start_time: NOW, actual_end_time: NOW });
    });

    it('al reabrir debe borrar el fin y conservar el inicio', () => {
      const result = TaskStateMachine.transition(Status.Completed, Status.InProgress, { actual_start_time: EARLIER, actual_end_time: NOW }, NOW);
      expect(result.dates).to.deep.equal({ actual_start_time: EARLIER, actual_end_time: null });
    });

    it('al volver a No iniciada debe borrar ambas fechas', () => {
      const result = TaskStateMachine.transition(Status.InProgress, Status.NotStarted, { actual_start_time: EARLIER, actual_end_time: null }, NOW);
      expect(result.dates).to.deep.equal(none);
    });

    it('sin cambio de estado debe devolver las fechas intactas y changed en false', () => {
      const dates = { actual_start_time: EARLIER, actual_end_time: null };
      const result = TaskStateMachine.transition(Status.InProgress, Status.InProgress, dates, NOW);
      expect(result).to.deep.equal({ status: Status.InProgress, dates, changed: false });
    });

    it('debe lanzar InvalidTransitionError ante una transición prohibida', () => {
      expect(() => TaskStateMachine.transition(Status.NotStarted, Status.Completed, none, NOW)).to.throw(InvalidTransitionError);
    });

    it('no debe modificar el objeto de fechas recibido', () => {
      const dates = { actual_start_time: EARLIER, actual_end_time: null };
      TaskStateMachine.transition(Status.InProgress, Status.Completed, dates, NOW);
      expect(dates).to.deep.equal({ actual_start_time: EARLIER, actual_end_time: null });
    });

    it('debe usar la fecha actual por defecto cuando no se indica una', () => {
      const before = Date.now();
      const result = TaskStateMachine.transition(Status.NotStarted, Status.InProgress, none);
      expect((result.dates.actual_start_time as Date).getTime()).to.be.within(before, Date.now());
    });
  });
});
