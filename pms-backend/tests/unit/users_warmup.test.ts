// tests/unit/users_warmup.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { UsersUtil } from '../../src/components/users/users_controller';
import { CacheUtil } from '../../src/utils/cache_util';
import { testState } from '../helpers/state';

describe('Pruebas con stubs: precarga de usuarios en caché', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('debe guardar cada usuario en el espacio User y sin contraseña', async () => {
    const set = sinon.stub(CacheUtil, 'set').resolves(true);
    sinon.stub(console, 'log');

    await UsersUtil.putAllUsersInCache();

    expect(set.callCount).to.be.at.least(1);
    for (const call of set.getCalls()) {
      expect(call.args[0]).to.equal('User');
      expect(call.args[2]).to.not.have.property('password');
    }
    expect(set.getCalls().map((call) => call.args[1])).to.include(testState.adminUserId);
  });

  it('debe informar cuántos usuarios se guardaron realmente', async () => {
    sinon.stub(CacheUtil, 'set').resolves(false);
    const log = sinon.stub(console, 'log');

    await UsersUtil.putAllUsersInCache();

    expect(String(log.lastCall.args[0])).to.match(/Usuarios cargados en caché: 0 de \d+/);
  });
});
