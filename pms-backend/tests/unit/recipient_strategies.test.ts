// tests/unit/recipient_strategies.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { AssigneeStrategy, ProjectMembersStrategy } from '../../src/notifications/recipient_strategies';
import { ProjectsUtil } from '../../src/utils/projects_util';
import { DatabaseUtil } from '../../src/utils/db';
import { Tasks } from '../../src/components/tasks/tasks_entity';

const ACTOR = '11111111-1111-4111-8111-111111111111';
const ASSIGNEE = '22222222-2222-4222-8222-222222222222';
const PROJECT = '33333333-3333-4333-8333-333333333333';

const task = (overrides: Partial<Tasks> = {}): Tasks => ({ task_id: 't1', name: 'Tarea', project_id: PROJECT, user_id: null, ...overrides } as Tasks);

describe('Pruebas con stubs: estrategias de destinatarios (Strategy)', () => {
  afterEach(() => {
    sinon.restore();
  });

  describe('ProjectMembersStrategy', () => {
    it('debe devolver los correos de los miembros del proyecto excluyendo a quien actúa', async () => {
      const members = sinon.stub(ProjectsUtil, 'getProjectMembers').resolves([
        { user_id: 'a', email: 'a@test.local' },
        { user_id: 'b', email: 'b@test.local' }
      ] as any);

      expect(await new ProjectMembersStrategy().resolve(task(), ACTOR)).to.deep.equal(['a@test.local', 'b@test.local']);
      expect(members.calledOnceWithExactly(PROJECT, ACTOR)).to.equal(true);
    });

    it('debe devolver una lista vacía cuando el proyecto no tiene otros miembros', async () => {
      sinon.stub(ProjectsUtil, 'getProjectMembers').resolves([]);
      expect(await new ProjectMembersStrategy().resolve(task(), ACTOR)).to.deep.equal([]);
    });
  });

  describe('AssigneeStrategy', () => {
    const stubUser = (user: { email: string } | null) =>
      sinon.stub(DatabaseUtil.prototype, 'getRepository').returns({ findOne: async () => user } as any);

    it('debe devolver solo el correo del usuario asignado', async () => {
      stubUser({ email: 'asignado@test.local' });
      expect(await new AssigneeStrategy().resolve(task({ user_id: ASSIGNEE }), ACTOR)).to.deep.equal(['asignado@test.local']);
    });

    it('no debe consultar a los miembros del proyecto', async () => {
      stubUser({ email: 'asignado@test.local' });
      const members = sinon.stub(ProjectsUtil, 'getProjectMembers').resolves([]);
      await new AssigneeStrategy().resolve(task({ user_id: ASSIGNEE }), ACTOR);
      expect(members.called).to.equal(false);
    });

    it('debe devolver una lista vacía sin responsable, con auto-asignación o con un id inválido', async () => {
      const repository = stubUser({ email: 'x@test.local' });
      const strategy = new AssigneeStrategy();

      expect(await strategy.resolve(task({ user_id: null }), ACTOR)).to.deep.equal([]);
      expect(await strategy.resolve(task({ user_id: ACTOR }), ACTOR)).to.deep.equal([]);
      expect(await strategy.resolve(task({ user_id: 'no-uuid' }), ACTOR)).to.deep.equal([]);
      expect(repository.called).to.equal(false);
    });

    it('debe devolver una lista vacía cuando el usuario ya no existe', async () => {
      stubUser(null);
      expect(await new AssigneeStrategy().resolve(task({ user_id: ASSIGNEE }), ACTOR)).to.deep.equal([]);
    });
  });
});
