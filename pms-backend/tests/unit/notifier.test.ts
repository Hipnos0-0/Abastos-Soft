// tests/unit/notifier.test.ts
import http from 'http';
import { AddressInfo } from 'net';
import { expect } from 'chai';
import sinon from 'sinon';
import { NotificationUtil } from '../../src/utils/notification_util';
import {
  EmailNotifierAdapter,
  INotifier,
  createWebhookNotifier,
  getNotifiers,
  htmlToText,
  notifyAll,
  resetNotifiers
} from '../../src/notifications/notifier';

const message = {
  recipients: ['uno@test.local', 'dos@test.local'],
  subject: 'Asunto de prueba',
  html: '<p>Hola <b>mundo</b> &amp; &lt;todos&gt;</p>'
};

const startWebhook = async (status = 200) => {
  const received: { path?: string; body: any }[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      received.push({ path: req.url, body: JSON.parse(body || '{}') });
      res.writeHead(status);
      res.end();
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    received,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); })
  };
};

describe('Pruebas con stubs: notificaciones por varios canales (Adapter)', () => {
  const savedWebhook = process.env.NOTIFY_WEBHOOK_URL;

  beforeEach(() => {
    delete process.env.NOTIFY_WEBHOOK_URL;
    resetNotifiers();
  });

  afterEach(() => {
    sinon.restore();
    if (savedWebhook === undefined) delete process.env.NOTIFY_WEBHOOK_URL;
    else process.env.NOTIFY_WEBHOOK_URL = savedWebhook;
    resetNotifiers();
  });

  describe('htmlToText', () => {
    it('debe quitar las etiquetas y decodificar las entidades', () => {
      expect(htmlToText(message.html)).to.equal('Hola mundo & <todos>');
    });
  });

  describe('EmailNotifierAdapter', () => {
    it('debe adaptar el mensaje a la cola de correos', async () => {
      const enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
      await new EmailNotifierAdapter().notify(message);

      expect(enqueue.calledOnceWithExactly(message.recipients, message.subject, message.html)).to.equal(true);
    });

    it('debe propagar el error de la cola', async () => {
      sinon.stub(NotificationUtil, 'enqueueEmails').rejects(new Error('Redis caído'));
      let error = '';
      try {
        await new EmailNotifierAdapter().notify(message);
      } catch (caught: any) {
        error = caught.message;
      }
      expect(error).to.equal('Redis caído');
    });
  });

  describe('WebhookNotifierAdapter', () => {
    it('debe enviar asunto y texto plano, sin exponer los correos de los destinatarios', async () => {
      const server = await startWebhook();
      try {
        await createWebhookNotifier(`${server.url}/hooks/abc?token=xyz`).notify(message);

        expect(server.received).to.have.lengthOf(1);
        expect(server.received[0].path).to.equal('/hooks/abc?token=xyz');
        expect(server.received[0].body).to.deep.equal({
          subject: 'Asunto de prueba',
          text: 'Hola mundo & <todos>',
          recipientsCount: 2
        });
        expect(JSON.stringify(server.received[0].body)).to.not.include('test.local');
      } finally {
        await server.close();
      }
    });

    it('debe fallar cuando el webhook responde con error', async () => {
      const server = await startWebhook(500);
      try {
        let error = '';
        try {
          await createWebhookNotifier(server.url + '/x').notify(message);
        } catch (caught: any) {
          error = caught.message;
        }
        expect(error).to.equal('HTTP 500');
      } finally {
        await server.close();
      }
    });

    it('debe rechazar una URL de webhook inválida', () => {
      expect(() => createWebhookNotifier('esto no es una url')).to.throw();
      expect(() => createWebhookNotifier('ftp://servidor/x')).to.throw('http o https');
    });
  });

  describe('getNotifiers', () => {
    it('debe incluir solo el correo cuando no hay webhook configurado', () => {
      expect(getNotifiers().map((notifier) => notifier.name)).to.deep.equal(['email']);
    });

    it('debe agregar el webhook cuando NOTIFY_WEBHOOK_URL está definido', () => {
      process.env.NOTIFY_WEBHOOK_URL = 'http://127.0.0.1:9/hook';
      expect(getNotifiers().map((notifier) => notifier.name)).to.deep.equal(['email', 'webhook']);
    });

    it('debe reutilizar la misma lista entre llamadas', () => {
      expect(getNotifiers()).to.equal(getNotifiers());
    });
  });

  describe('notifyAll', () => {
    const channel = (name: string, behavior: () => Promise<void>): INotifier & { calls: number } => {
      const notifier = { name, calls: 0, notify: async () => { notifier.calls++; await behavior(); } };
      return notifier;
    };

    it('no debe enviar nada cuando no hay destinatarios', async () => {
      const first = channel('a', async () => undefined);
      await notifyAll({ ...message, recipients: [] }, [first]);
      expect(first.calls).to.equal(0);
    });

    it('debe enviar por todos los canales', async () => {
      const first = channel('a', async () => undefined);
      const second = channel('b', async () => undefined);
      await notifyAll(message, [first, second]);
      expect([first.calls, second.calls]).to.deep.equal([1, 1]);
    });

    it('debe intentar todos los canales aunque uno falle y reportar cuál falló', async () => {
      const broken = channel('webhook', async () => { throw new Error('sin conexión'); });
      const healthy = channel('email', async () => undefined);

      let error = '';
      try {
        await notifyAll(message, [broken, healthy]);
      } catch (caught: any) {
        error = caught.message;
      }

      expect(healthy.calls).to.equal(1);
      expect(error).to.equal('webhook: sin conexión');
    });

    it('debe combinar los errores de varios canales', async () => {
      const first = channel('email', async () => { throw new Error('Redis caído'); });
      const second = channel('webhook', async () => { throw new Error('HTTP 500'); });

      let error = '';
      try {
        await notifyAll(message, [first, second]);
      } catch (caught: any) {
        error = caught.message;
      }
      expect(error).to.equal('email: Redis caído; webhook: HTTP 500');
    });
  });
});
