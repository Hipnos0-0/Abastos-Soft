// tests/unit/task_notifications.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { TaskNotifications } from '../../src/utils/task_notifications';
import { NotificationUtil } from '../../src/utils/notification_util';
import { ProjectsUtil } from '../../src/utils/projects_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Status, Tasks } from '../../src/components/tasks/tasks_entity';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';

const buildTask = (overrides: Partial<Tasks> = {}): Tasks =>
  ({ task_id: 't1', name: 'Diseñar API', project_id: PROJECT, user_id: null, status: Status.InProgress, ...overrides } as Tasks);

describe('Pruebas con stubs: notificaciones de tareas', () => {
  let enqueue: sinon.SinonStub;
  let members: sinon.SinonStub;

  beforeEach(() => {
    enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    members = sinon.stub(ProjectsUtil, 'getProjectMembers').resolves([
      { user_id: 'm1', email: 'uno@test.local' },
      { user_id: 'm2', email: 'dos@test.local' }
    ] as any);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('created', () => {
    it('debe encolar un correo por miembro excluyendo a quien creó la tarea', async () => {
      await TaskNotifications.created(buildTask(), ACTOR);

      expect(members.calledWith(PROJECT, ACTOR)).to.equal(true);
      const [recipients, subject] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal(['uno@test.local', 'dos@test.local']);
      expect(subject).to.equal('Nueva tarea creada: Diseñar API');
    });

    it('debe escapar el HTML del nombre de la tarea', async () => {
      await TaskNotifications.created(buildTask({ name: '<script>alert(1)</script>' }), ACTOR);
      const html: string = enqueue.firstCall.args[2];
      expect(html).to.not.include('<script>');
      expect(html).to.include('&lt;script&gt;');
    });
  });

  describe('statusChanged', () => {
    it('debe indicar el estado anterior y el nuevo en español', async () => {
      await TaskNotifications.statusChanged(buildTask({ status: Status.Completed }), Status.InProgress, ACTOR);

      const [recipients, subject, html] = enqueue.firstCall.args;
      expect(recipients).to.have.lengthOf(2);
      expect(subject).to.equal('Estado actualizado: Diseñar API');
      expect(html).to.include('En progreso').and.to.include('Completada');
    });
  });

  describe('commented', () => {
    it('debe incluir el comentario escapado y excluir al autor', async () => {
      await TaskNotifications.commented(buildTask(), 'Revisar <b>esto</b>', ACTOR);

      expect(members.calledWith(PROJECT, ACTOR)).to.equal(true);
      const [, subject, html] = enqueue.firstCall.args;
      expect(subject).to.equal('Nuevo comentario en: Diseñar API');
      expect(html).to.include('Revisar &lt;b&gt;esto&lt;/b&gt;');
    });
  });

  describe('assigned', () => {
    it('debe notificar solo al usuario asignado', async () => {
      sinon.stub(DatabaseUtil.prototype, 'getRepository').returns({
        findOne: async () => ({ email: 'asignado@test.local' })
      } as any);

      await TaskNotifications.assigned(buildTask({ user_id: OTHER }), ACTOR);

      const [recipients, subject] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal(['asignado@test.local']);
      expect(subject).to.equal('Te asignaron la tarea: Diseñar API');
      expect(members.called).to.equal(false);
    });

    it('no debe notificar cuando la tarea queda sin responsable', async () => {
      await TaskNotifications.assigned(buildTask({ user_id: null }), ACTOR);
      expect(enqueue.called).to.equal(false);
    });

    it('no debe notificar a quien se asigna la tarea a sí mismo', async () => {
      await TaskNotifications.assigned(buildTask({ user_id: ACTOR }), ACTOR);
      expect(enqueue.called).to.equal(false);
    });

    it('no debe notificar cuando el id del usuario asignado no es un UUID', async () => {
      await TaskNotifications.assigned(buildTask({ user_id: 'no-es-uuid' }), ACTOR);
      expect(enqueue.called).to.equal(false);
    });

    it('no debe notificar cuando el usuario asignado no existe', async () => {
      sinon.stub(DatabaseUtil.prototype, 'getRepository').returns({ findOne: async () => null } as any);
      await TaskNotifications.assigned(buildTask({ user_id: OTHER }), ACTOR);
      expect(enqueue.called).to.equal(false);
    });
  });

  describe('tolerancia a fallos', () => {
    it('no debe lanzar error si Redis no está disponible, solo registrarlo', async () => {
      enqueue.rejects(new Error('Stream isn\'t writeable'));
      const consoleError = sinon.stub(console, 'error');

      await TaskNotifications.created(buildTask(), ACTOR);

      expect(consoleError.calledOnce).to.equal(true);
      expect(String(consoleError.firstCall.args[0])).to.include('No se pudo encolar la notificación');
    });
  });
});
