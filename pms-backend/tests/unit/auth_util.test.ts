// tests/unit/auth_util.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import * as jwt from 'jsonwebtoken';
import { authorize, hasPermission, requirePermission } from '../../src/utils/auth_util';
import { SERVER_CONST } from '../../src/utils/common';
import { UsersUtil } from '../../src/components/users/users_controller';
import { RolesUtil } from '../../src/components/roles/roles_controller';

const fakeResponse = () => {
  const res: any = {};
  res.status = sinon.stub().returns(res);
  res.json = sinon.stub().returns(res);
  return res;
};

const requestWithToken = (token?: string): any => ({
  headers: token ? { authorization: `Bearer ${token}` } : {}
});

const sign = (payload: object, options: jwt.SignOptions = { expiresIn: 60 }) =>
  jwt.sign(payload, SERVER_CONST.JWTSECRET, options);

describe('Pruebas unitarias: autorización con JWT', () => {
  let getUser: sinon.SinonStub;
  let getRights: sinon.SinonStub;

  beforeEach(() => {
    getUser = sinon.stub(UsersUtil, 'getUserFromUsername');
    getRights = sinon.stub(RolesUtil, 'getAllRightsFromRoles');
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('authorize', () => {
    it('debe responder 401 cuando falta el encabezado Authorization', async () => {
      const res = fakeResponse();
      const next = sinon.stub();
      await authorize(requestWithToken(), res, next);
      expect(res.status.calledWith(401)).to.equal(true);
      expect(res.json.firstCall.args[0].message).to.equal('Token de autorización ausente');
      expect(next.called).to.equal(false);
    });

    it('debe responder 401 con un token de firma alterada', async () => {
      const res = fakeResponse();
      const next = sinon.stub();
      await authorize(requestWithToken(sign({ username: 'ismael' }) + 'x'), res, next);
      expect(res.status.calledWith(401)).to.equal(true);
      expect(next.called).to.equal(false);
    });

    it('debe responder 401 con un token expirado', async () => {
      const res = fakeResponse();
      const next = sinon.stub();
      await authorize(requestWithToken(sign({ username: 'ismael' }, { expiresIn: -10 })), res, next);
      expect(res.status.calledWith(401)).to.equal(true);
      expect(next.called).to.equal(false);
    });

    it('debe rechazar un token sin username, como el de recuperación de contraseña, sin consultar usuarios', async () => {
      const res = fakeResponse();
      const next = sinon.stub();
      await authorize(requestWithToken(sign({ email: 'superadmin@pms.com' })), res, next);
      expect(res.status.calledWith(401)).to.equal(true);
      expect(getUser.called).to.equal(false);
      expect(next.called).to.equal(false);
    });

    it('debe responder 401 cuando el usuario del token ya no existe', async () => {
      getUser.resolves(null);
      const res = fakeResponse();
      const next = sinon.stub();
      await authorize(requestWithToken(sign({ username: 'borrado' })), res, next);
      expect(res.status.calledWith(401)).to.equal(true);
      expect(next.called).to.equal(false);
    });

    it('debe cargar req.user con los permisos de sus roles y continuar', async () => {
      getUser.resolves({ user_id: 'u1', username: 'ismael', email: 'i@test.local', role_ids: ['r1'] });
      getRights.resolves(['get_all_projects', 'add_project']);
      const req = requestWithToken(sign({ username: 'ismael' }));
      const res = fakeResponse();
      const next = sinon.stub();

      await authorize(req, res, next);

      expect(next.calledOnce).to.equal(true);
      expect(getRights.calledWith(['r1'])).to.equal(true);
      expect(req.user).to.deep.equal({
        user_id: 'u1',
        username: 'ismael',
        email: 'i@test.local',
        rights: ['get_all_projects', 'add_project']
      });
    });
  });

  describe('hasPermission', () => {
    it('debe devolver true solo cuando el permiso está en la lista', () => {
      expect(hasPermission(['a', 'b'], 'a')).to.equal(true);
      expect(hasPermission(['a', 'b'], 'c')).to.equal(false);
    });

    it('debe devolver false cuando no hay lista de permisos', () => {
      expect(hasPermission(undefined, 'a')).to.equal(false);
      expect(hasPermission('a' as any, 'a')).to.equal(false);
    });
  });

  describe('requirePermission', () => {
    it('debe continuar cuando el usuario tiene el permiso', () => {
      const next = sinon.stub();
      requirePermission('add_project')({ user: { rights: ['add_project'] } } as any, fakeResponse(), next);
      expect(next.calledOnce).to.equal(true);
    });

    it('debe responder 403 cuando falta el permiso', () => {
      const res = fakeResponse();
      const next = sinon.stub();
      requirePermission('delete_user')({ user: { rights: ['add_project'] } } as any, res, next);
      expect(res.status.calledWith(403)).to.equal(true);
      expect(next.called).to.equal(false);
    });

    it('debe responder 403 cuando no hay usuario en la petición', () => {
      const res = fakeResponse();
      requirePermission('add_project')({} as any, res, sinon.stub() as any);
      expect(res.status.calledWith(403)).to.equal(true);
    });
  });
});
