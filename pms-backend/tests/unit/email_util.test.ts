// tests/unit/email_util.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import nodemailer from 'nodemailer';

type EmailModule = typeof import('../../src/utils/email_util');

const loadFresh = (): EmailModule => {
  const path = require.resolve('../../src/utils/email_util');
  delete require.cache[path];
  return require(path);
};

const ENV_KEYS = ['SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM'];

describe('Pruebas con stubs: envío de correo (email_util)', () => {
  const savedEnv: Record<string, string | undefined> = {};
  let transport: { sendMail: sinon.SinonStub };
  let createTransport: sinon.SinonStub;

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      savedEnv[key] = process.env[key];
      delete process.env[key];
    }
    transport = { sendMail: sinon.stub().resolves({ messageId: 'abc' }) };
    createTransport = sinon.stub(nodemailer, 'createTransport').returns(transport as any);
  });

  afterEach(() => {
    sinon.restore();
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
  });

  describe('con servidor SMTP configurado (Gmail)', () => {
    beforeEach(() => {
      process.env.SMTP_HOST = 'smtp.gmail.com';
      process.env.SMTP_USER = 'cuenta@gmail.com';
      process.env.SMTP_PASS = 'contrasena-de-aplicacion';
    });

    it('debe conectar con STARTTLS obligatorio y las credenciales del entorno', async () => {
      const { sendMail } = loadFresh();

      expect(await sendMail('destino@test.local', 'Asunto', '<p>hola</p>')).to.equal(true);

      expect(createTransport.calledOnce).to.equal(true);
      expect(createTransport.firstCall.args[0]).to.deep.equal({
        host: 'smtp.gmail.com',
        port: 587,
        secure: false,
        requireTLS: true,
        auth: { user: 'cuenta@gmail.com', pass: 'contrasena-de-aplicacion' }
      });
    });

    it('debe usar SMTP_USER como remitente cuando no hay SMTP_FROM', async () => {
      const { sendMail } = loadFresh();
      await sendMail('destino@test.local', 'Asunto', '<p>hola</p>');

      expect(transport.sendMail.firstCall.args[0]).to.deep.equal({
        from: 'cuenta@gmail.com',
        to: 'destino@test.local',
        subject: 'Asunto',
        html: '<p>hola</p>'
      });
    });

    it('debe preferir SMTP_FROM como remitente', async () => {
      process.env.SMTP_FROM = '"Sistema PMS" <cuenta@gmail.com>';
      const { sendMail } = loadFresh();
      await sendMail('destino@test.local', 'Asunto', '<p>hola</p>');

      expect(transport.sendMail.firstCall.args[0].from).to.equal('"Sistema PMS" <cuenta@gmail.com>');
    });

    it('debe respetar SMTP_PORT y SMTP_SECURE', async () => {
      process.env.SMTP_PORT = '465';
      process.env.SMTP_SECURE = 'true';
      const { sendMail } = loadFresh();
      await sendMail('destino@test.local', 'Asunto', '<p>hola</p>');

      expect(createTransport.firstCall.args[0]).to.include({ port: 465, secure: true });
    });

    it('debe reutilizar el transporte entre envíos', async () => {
      const { sendMail } = loadFresh();
      await sendMail('uno@test.local', 'A', 'a');
      await sendMail('dos@test.local', 'B', 'b');

      expect(createTransport.calledOnce).to.equal(true);
      expect(transport.sendMail.calledTwice).to.equal(true);
    });

    it('debe devolver false y registrar el error cuando el servidor rechaza el correo', async () => {
      transport.sendMail.rejects(new Error('535 Username and Password not accepted'));
      const consoleLog = sinon.stub(console, 'log');
      const { sendMail } = loadFresh();

      expect(await sendMail('destino@test.local', 'Asunto', '<p>hola</p>')).to.equal(false);
      expect(String(consoleLog.firstCall.args[0])).to.include('Error al enviar correo');
    });
  });

  describe('sin servidor SMTP (cuenta de prueba Ethereal)', () => {
    it('debe crear una cuenta de prueba y usar el remitente por defecto', async () => {
      sinon.stub(nodemailer, 'createTestAccount').resolves({ user: 'ethereal-user', pass: 'ethereal-pass' } as any);
      sinon.stub(console, 'log');
      const { sendMail } = loadFresh();

      expect(await sendMail('destino@test.local', 'Asunto', '<p>hola</p>')).to.equal(true);

      expect(createTransport.firstCall.args[0]).to.deep.equal({
        host: 'smtp.ethereal.email',
        port: 587,
        secure: false,
        auth: { user: 'ethereal-user', pass: 'ethereal-pass' }
      });
      expect(transport.sendMail.firstCall.args[0].from).to.equal('"Sistema PMS" <no-reply@pms.local>');
    });

    it('debe devolver false cuando no se puede crear la cuenta de prueba', async () => {
      sinon.stub(nodemailer, 'createTestAccount').rejects(new Error('sin red'));
      sinon.stub(console, 'log');
      const { sendMail } = loadFresh();

      expect(await sendMail('destino@test.local', 'Asunto', '<p>hola</p>')).to.equal(false);
    });
  });
});
