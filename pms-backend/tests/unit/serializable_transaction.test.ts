// tests/unit/serializable_transaction.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { executeSerializableTransaction, isRetryableTransactionError, runSerializable } from '../../src/utils/serializable_transaction';

const serializationError = () => Object.assign(new Error('could not serialize access due to read/write dependencies among transactions'), { code: '40001' });

describe('Pruebas unitarias: reintento de transacciones SERIALIZABLE', () => {
  let delays: number[];
  let warn: sinon.SinonStub;
  const options = (overrides: object = {}) => ({
    maxRetries: 3,
    initialDelayMs: 100,
    sleep: async (ms: number) => { delays.push(ms); },
    random: () => 0,
    logger: { warn },
    ...overrides
  });

  beforeEach(() => {
    delays = [];
    warn = sinon.stub();
  });

  describe('isRetryableTransactionError', () => {
    it('debe reconocer 40001 y 40P01 por código, también dentro de driverError', () => {
      expect(isRetryableTransactionError({ code: '40001' })).to.equal(true);
      expect(isRetryableTransactionError({ code: '40P01' })).to.equal(true);
      expect(isRetryableTransactionError({ driverError: { code: '40001' } })).to.equal(true);
    });

    it('debe reconocer los mensajes de conflicto aunque no traigan código', () => {
      expect(isRetryableTransactionError(new Error('ERROR: could not serialize access due to concurrent update'))).to.equal(true);
      expect(isRetryableTransactionError(new Error('deadlock detected'))).to.equal(true);
    });

    it('no debe reintentar errores de negocio, de datos ni valores raros', () => {
      expect(isRetryableTransactionError(new Error('Límite alcanzado'))).to.equal(false);
      expect(isRetryableTransactionError({ code: '23505' })).to.equal(false);
      expect(isRetryableTransactionError(null)).to.equal(false);
      expect(isRetryableTransactionError(undefined)).to.equal(false);
      expect(isRetryableTransactionError('texto')).to.equal(false);
    });
  });

  describe('executeSerializableTransaction', () => {
    it('debe devolver el resultado sin esperar cuando no hay conflicto', async () => {
      const operation = sinon.stub().resolves('ok');
      expect(await executeSerializableTransaction(operation, options())).to.equal('ok');
      expect(operation.calledOnce).to.equal(true);
      expect(delays).to.deep.equal([]);
      expect(warn.called).to.equal(false);
    });

    it('debe reintentar tras un conflicto y devolver el resultado del siguiente intento', async () => {
      const operation = sinon.stub();
      operation.onFirstCall().rejects(serializationError());
      operation.onSecondCall().resolves('ok');

      expect(await executeSerializableTransaction(operation, options())).to.equal('ok');
      expect(operation.callCount).to.equal(2);
      expect(delays).to.deep.equal([100]);
      expect(warn.calledOnce).to.equal(true);
      expect(warn.firstCall.args[0]).to.include('Reintento 1/3').and.include('100ms');
    });

    it('debe pasar el número de intento a la operación', async () => {
      const seen: number[] = [];
      await executeSerializableTransaction(async (attempt) => {
        seen.push(attempt);
        if (attempt < 3) throw serializationError();
        return attempt;
      }, options());
      expect(seen).to.deep.equal([1, 2, 3]);
    });

    it('debe duplicar la espera en cada reintento y sumar el jitter', async () => {
      const operation = sinon.stub().rejects(serializationError());
      let failure: unknown;
      try {
        await executeSerializableTransaction(operation, options({ random: () => 0.5, maxRetries: 4 }));
      } catch (error) {
        failure = error;
      }

      expect(failure).to.be.instanceOf(Error);
      expect(delays).to.deep.equal([125, 225, 425, 825]);
    });

    it('debe relanzar el último error tras agotar los reintentos: 1 intento + maxRetries', async () => {
      const operation = sinon.stub().rejects(serializationError());
      let code: string | undefined;
      try {
        await executeSerializableTransaction(operation, options({ maxRetries: 2 }));
      } catch (error: any) {
        code = error.code;
      }

      expect(code).to.equal('40001');
      expect(operation.callCount).to.equal(3);
      expect(delays).to.have.lengthOf(2);
    });

    it('no debe reintentar cuando maxRetries es 0', async () => {
      const operation = sinon.stub().rejects(serializationError());
      let failed = false;
      try {
        await executeSerializableTransaction(operation, options({ maxRetries: 0 }));
      } catch {
        failed = true;
      }
      expect(failed).to.equal(true);
      expect(operation.callCount).to.equal(1);
    });

    it('debe relanzar de inmediato los errores que no son de concurrencia', async () => {
      const operation = sinon.stub().rejects(new Error('Límite alcanzado'));
      let message = '';
      try {
        await executeSerializableTransaction(operation, options());
      } catch (error: any) {
        message = error.message;
      }

      expect(message).to.equal('Límite alcanzado');
      expect(operation.calledOnce).to.equal(true);
      expect(delays).to.deep.equal([]);
    });

    it('debe reintentar también los interbloqueos', async () => {
      const operation = sinon.stub();
      operation.onFirstCall().rejects(Object.assign(new Error('deadlock detected'), { code: '40P01' }));
      operation.onSecondCall().resolves(7);
      expect(await executeSerializableTransaction(operation, options())).to.equal(7);
    });

    it('debe usar los valores por defecto sin opciones, sin esperar si no hay fallo', async () => {
      expect(await executeSerializableTransaction(async () => 'sin opciones')).to.equal('sin opciones');
    });
  });

  describe('runSerializable', () => {
    it('debe abrir cada intento como una transacción SERIALIZABLE nueva', async () => {
      const transaction = sinon.stub();
      transaction.onFirstCall().rejects(serializationError());
      transaction.onSecondCall().callsFake(async (_level: string, work: (manager: unknown) => Promise<string>) => work('manager'));

      const result = await runSerializable({ transaction } as any, async (manager) => `hecho con ${manager}`, options());

      expect(result).to.equal('hecho con manager');
      expect(transaction.callCount).to.equal(2);
      expect(transaction.firstCall.args[0]).to.equal('SERIALIZABLE');
      expect(transaction.secondCall.args[0]).to.equal('SERIALIZABLE');
    });
  });
});
