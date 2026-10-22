// tests/unit/validator.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { isUuid, validateId } from '../../src/utils/validator';

const fakeResponse = () => {
  const res: any = {};
  res.status = sinon.stub().returns(res);
  res.json = sinon.stub().returns(res);
  return res;
};

describe('Pruebas unitarias: validador de identificadores', () => {
  describe('isUuid', () => {
    it('debe aceptar UUID válidos', () => {
      expect(isUuid('7391eabc-0138-4e21-9050-cff7269a0e4a')).to.equal(true);
      expect(isUuid('7391EABC-0138-4E21-9050-CFF7269A0E4A')).to.equal(true);
    });

    it('debe rechazar textos que no son UUID', () => {
      expect(isUuid('abc')).to.equal(false);
      expect(isUuid('7391eabc-0138-4e21-9050')).to.equal(false);
      expect(isUuid('')).to.equal(false);
    });

    it('debe rechazar valores que no son texto', () => {
      expect(isUuid(undefined)).to.equal(false);
      expect(isUuid(null)).to.equal(false);
      expect(isUuid(123)).to.equal(false);
    });
  });

  describe('validateId', () => {
    it('debe llamar a next cuando el id es un UUID', () => {
      const next = sinon.stub();
      const res = fakeResponse();
      validateId({ params: { id: '7391eabc-0138-4e21-9050-cff7269a0e4a' } } as any, res, next);
      expect(next.calledOnce).to.equal(true);
      expect(res.status.called).to.equal(false);
    });

    it('debe responder 404 sin llamar a next cuando el id no es válido', () => {
      const next = sinon.stub();
      const res = fakeResponse();
      validateId({ params: { id: 'no-es-uuid' } } as any, res, next);
      expect(next.called).to.equal(false);
      expect(res.status.calledWith(404)).to.equal(true);
      expect(res.json.firstCall.args[0]).to.include({ statusCode: 404, status: 'error' });
    });
  });
});
