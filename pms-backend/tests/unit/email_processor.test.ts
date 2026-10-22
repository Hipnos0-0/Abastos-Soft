// tests/unit/email_processor.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { UnrecoverableError } from 'bullmq';
import { EmailProcessorDeps, buildEmailPipeline, processEmailJob } from '../../src/workers/email_processor';

const VALID = { to: 'destino@test.local', subject: 'Asunto', html: '<p>cuerpo</p>' };

describe('Pruebas con stubs: procesamiento de correos (Middleware)', () => {
  let send: sinon.SinonStub;
  let log: sinon.SinonStub;
  let clock: number;
  let deps: EmailProcessorDeps;

  beforeEach(() => {
    send = sinon.stub().resolves(true);
    log = sinon.stub();
    clock = 1000;
    deps = { send, logger: { log }, now: () => (clock += 25) };
  });

  const rejection = async (job: { id?: string; data: unknown }): Promise<any> => {
    try {
      await processEmailJob(job, deps);
    } catch (error) {
      return error;
    }
    return undefined;
  };

  describe('trabajo válido', () => {
    it('debe enviar el correo con los datos del trabajo', async () => {
      await processEmailJob({ id: '7', data: VALID }, deps);
      expect(send.calledOnceWithExactly(VALID.to, VALID.subject, VALID.html)).to.equal(true);
    });

    it('debe registrar el éxito con el destinatario, el id del trabajo y la duración', async () => {
      await processEmailJob({ id: '7', data: VALID }, deps);
      expect(log.calledOnce).to.equal(true);
      expect(log.firstCall.args[0]).to.equal('[OK] Correo enviado a destino@test.local (job 7) en 25 ms');
    });

    it('debe ignorar campos adicionales del trabajo', async () => {
      await processEmailJob({ id: '1', data: { ...VALID, extra: 'x' } }, deps);
      expect(send.calledOnce).to.equal(true);
    });
  });

  describe('validación', () => {
    const invalid: [string, unknown, string][] = [
      ['sin destinatario', { subject: 'a', html: 'b' }, 'destinatario inválido'],
      ['destinatario sin arroba', { ...VALID, to: 'no-es-correo' }, 'destinatario inválido'],
      ['destinatario con espacios', { ...VALID, to: 'a b@test.local' }, 'destinatario inválido'],
      ['destinatario que no es texto', { ...VALID, to: 42 }, 'destinatario inválido'],
      ['asunto vacío', { ...VALID, subject: '   ' }, 'asunto inválido'],
      ['asunto demasiado largo', { ...VALID, subject: 'x'.repeat(201) }, 'asunto inválido'],
      ['cuerpo vacío', { ...VALID, html: '' }, 'cuerpo vacío'],
      ['cuerpo ausente', { to: VALID.to, subject: VALID.subject }, 'cuerpo vacío'],
      ['datos nulos', null, 'el trabajo no tiene datos'],
      ['datos de tipo texto', 'hola', 'el trabajo no tiene datos']
    ];

    for (const [label, data, problem] of invalid) {
      it(`debe rechazar el trabajo ${label} sin intentar enviar`, async () => {
        const error = await rejection({ id: '1', data });
        expect(error).to.be.instanceOf(UnrecoverableError);
        expect(error.message).to.include(problem);
        expect(send.called).to.equal(false);
        expect(log.called).to.equal(false);
      });
    }

    it('debe listar todos los problemas encontrados', async () => {
      const error = await rejection({ id: '1', data: { to: 'mal', subject: '', html: '' } });
      expect(error.message).to.equal('Datos de correo inválidos: destinatario inválido, asunto inválido, cuerpo vacío');
    });
  });

  describe('fallos de envío', () => {
    it('debe lanzar un error común, reintentable, cuando el envío devuelve false', async () => {
      send.resolves(false);
      const error = await rejection({ id: '1', data: VALID });

      expect(error).to.be.instanceOf(Error);
      expect(error).to.not.be.instanceOf(UnrecoverableError);
      expect(error.message).to.equal('Fallo al enviar correo a destino@test.local');
    });

    it('no debe registrar un éxito cuando el envío falla', async () => {
      send.resolves(false);
      await rejection({ id: '1', data: VALID });
      expect(log.called).to.equal(false);
    });

    it('debe propagar la excepción del servicio de correo', async () => {
      send.rejects(new Error('SMTP caído'));
      const error = await rejection({ id: '1', data: VALID });
      expect(error.message).to.equal('SMTP caído');
    });
  });

  describe('buildEmailPipeline', () => {
    it('debe crear un pipeline independiente en cada llamada', () => {
      expect(buildEmailPipeline(deps)).to.not.equal(buildEmailPipeline(deps));
    });

    it('debe permitir procesar varios trabajos en paralelo', async () => {
      await Promise.all(['a', 'b', 'c'].map((id) => processEmailJob({ id, data: { ...VALID, to: `${id}@test.local` } }, deps)));
      expect(send.callCount).to.equal(3);
      expect(send.getCalls().map((call) => call.args[0]).sort()).to.deep.equal(['a@test.local', 'b@test.local', 'c@test.local']);
    });
  });
});
