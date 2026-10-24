// tests/integration/rabbitmq.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import amqp, { Channel, ConsumeMessage, GetMessage } from 'amqplib';
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { NotificationUtil } from '../../src/utils/notification_util';
import { RabbitMQConnection, messagingNames } from '../../src/messaging/rabbitmq_connection';
import { EventPublisher, ROUTING_KEYS, newEventId } from '../../src/messaging/event_publisher';
import { consumeWithRetry, PermanentMessageError } from '../../src/messaging/consumer_support';
import { NotificationDeps, startNotificationConsumer } from '../../src/messaging/notification_consumer';
import { AuditRecord, startAuditConsumer } from '../../src/messaging/audit_consumer';
import { SimpleLogEngine } from '../../src/engines/simple_log_engine';

const BROKER_URL = process.env.TEST_RABBITMQ_URL || 'amqp://guest:guest@127.0.0.1:5672';
const BAD_URL = 'amqp://guest:guest@127.0.0.1:1';

const until = async <T>(read: () => Promise<T> | T, done: (value: T) => boolean, timeoutMs = 8000): Promise<T> => {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 50));
    value = await read();
  }
  return value;
};

const brokerAvailable = async (): Promise<boolean> => {
  try {
    const connection = await Promise.race([
      amqp.connect(BROKER_URL),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 3000))
    ]);
    await connection.close();
    return true;
  } catch {
    return false;
  }
};

const taskCreated = (overrides: object = {}) => ({
  eventId: newEventId(), taskId: 't-1', title: 'Diseñar DER', projectId: 'p-1', assignedToEmail: 'dev@test.local',
  createdAt: new Date().toISOString(), actorId: 'actor', recipients: ['a@test.local'], ...overrides
});

describe('Pruebas de integración: mensajería con RabbitMQ', () => {
  const prefix = `test_${process.pid}_`;
  const probeQueues: string[] = [];
  let rabbit: RabbitMQConnection;
  let probe: Channel;
  let directory: string;
  let token: string;
  let member: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let enqueue: sinon.SinonStub;
  let counter = 0;

  const auth = () => ({ Authorization: `Bearer ${token}` });
  const useBroker = (url: string | undefined) => {
    if (url) process.env.RABBITMQ_URL = url;
    else delete process.env.RABBITMQ_URL;
  };
  const collect = async (queue: string, pattern: string): Promise<ConsumeMessage[]> => {
    const received: ConsumeMessage[] = [];
    await probe.assertQueue(queue, { exclusive: true });
    await probe.bindQueue(queue, messagingNames().exchange, pattern);
    probeQueues.push(queue);
    await probe.consume(queue, (message) => {
      if (message) {
        received.push(message);
        probe.ack(message);
      }
    });
    return received;
  };
  const probeName = () => `${prefix}probe_${++counter}`;

  before(async function () {
    this.timeout(30000);
    if (!(await brokerAvailable())) this.skip();

    process.env.RABBITMQ_PREFIX = prefix;
    useBroker(BROKER_URL);
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-rabbit-it-'));
    rabbit = RabbitMQConnection.getInstance();
    await rabbit.connect();
    probe = await rabbit.createConsumerChannel();

    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    enqueue = NotificationUtil.enqueueEmails as sinon.SinonStub;
    token = await adminToken();
    member = await createRoleAndUser(token, 'miembrorabbit', 'get_details_task');
    projectId = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Rabbit', user_ids: [member.userId] })).body.data.project_id;
  });

  beforeEach(() => {
    enqueue?.resetHistory();
  });

  after(async function () {
    this.timeout(30000);
    sinon.restore();
    if (token) {
      await request(app).delete(`/api/projects/${projectId}`).set(auth());
      await request(app).delete(`/api/users/${member.userId}`).set(auth());
      await request(app).delete(`/api/roles/${member.roleId}`).set(auth());
    }
    if (probe) {
      const names = messagingNames();
      for (const queue of [names.notificationQueue, names.auditQueue, names.deadLetterQueue, `${prefix}retry_probe`, ...probeQueues]) {
        await probe.deleteQueue(queue).catch(() => undefined);
      }
      await probe.deleteExchange(names.exchange).catch(() => undefined);
      await probe.deleteExchange(names.deadLetterExchange).catch(() => undefined);
    }
    await rabbit?.close();
    delete process.env.RABBITMQ_URL;
    delete process.env.RABBITMQ_PREFIX;
    if (directory) fs.rmSync(directory, { recursive: true, force: true });
  });

  describe('conexión', () => {
    it('debe declarar el intercambiador topic duradero y la cola de mensajes muertos', async () => {
      const names = messagingNames();
      await probe.checkExchange(names.exchange);
      await probe.checkExchange(names.deadLetterExchange);
      expect((await probe.checkQueue(names.deadLetterQueue)).queue).to.equal(names.deadLetterQueue);
    });

    it('debe compartir una sola conexión y canal entre llamadas simultáneas', async () => {
      await rabbit.close();
      const channels = await Promise.all([rabbit.connect(), rabbit.connect(), rabbit.connect()]);

      expect(channels[0]).to.equal(channels[1]);
      expect(channels[1]).to.equal(channels[2]);
      expect(rabbit.isConnected()).to.equal(true);
      probe = await rabbit.createConsumerChannel();
    });

    it('debe poder cerrarse y volver a conectarse', async () => {
      await rabbit.close();
      expect(rabbit.isConnected()).to.equal(false);
      await rabbit.connect();
      expect(rabbit.isConnected()).to.equal(true);
      probe = await rabbit.createConsumerChannel();
    });

    it('debe fallar con claridad y sin dejar la conexión a medias cuando el broker no responde', async () => {
      await rabbit.close();
      let failed = false;
      try {
        await rabbit.connect(BAD_URL);
      } catch {
        failed = true;
      }
      expect(failed).to.equal(true);
      expect(rabbit.isConnected()).to.equal(false);

      await rabbit.connect();
      probe = await rabbit.createConsumerChannel();
    });
  });

  describe('publicación y enrutamiento', () => {
    it('debe publicar de forma persistente con confirmación y metadatos', async () => {
      const received = await collect(probeName(), 'task.event.*');
      const event = taskCreated();

      expect(await EventPublisher.publishTaskCreated(event)).to.equal(true);
      await until(() => received.length, (count) => count >= 1);

      const message = received[0];
      expect(message.fields.routingKey).to.equal('task.event.created');
      expect(message.properties.deliveryMode).to.equal(2);
      expect(message.properties.contentType).to.equal('application/json');
      expect(message.properties.messageId).to.equal(event.eventId);
      expect(JSON.parse(message.content.toString())).to.deep.equal(event);
    });

    it('debe respetar el patrón task.event.* y entregar todo a la suscripción #', async () => {
      const tasksOnly = await collect(probeName(), 'task.event.*');
      const everything = await collect(probeName(), '#');

      await EventPublisher.publishTaskCreated(taskCreated());
      await EventPublisher.publish('task.event.status_changed', { eventId: newEventId() });
      await EventPublisher.publish('billing.invoice.paid', { eventId: newEventId() });
      await until(() => everything.length, (count) => count >= 3);
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(tasksOnly.map((message) => message.fields.routingKey)).to.deep.equal(['task.event.created', 'task.event.status_changed']);
      expect(everything.map((message) => message.fields.routingKey)).to.have.members(['task.event.created', 'task.event.status_changed', 'billing.invoice.paid']);
    });

    it('debe duplicar cada evento hacia todas las colas suscritas (Pub/Sub)', async () => {
      const first = await collect(probeName(), 'task.event.created');
      const second = await collect(probeName(), 'task.event.created');

      await EventPublisher.publishTaskCreated(taskCreated());
      await until(() => first.length + second.length, (count) => count >= 2);

      expect(first).to.have.lengthOf(1);
      expect(second).to.have.lengthOf(1);
    });

    it('debe devolver false sin lanzar errores cuando el broker no está disponible', async () => {
      await rabbit.close();
      useBroker(BAD_URL);
      try {
        expect(await EventPublisher.publishTaskCreated(taskCreated())).to.equal(false);
      } finally {
        useBroker(BROKER_URL);
        await rabbit.connect();
        probe = await rabbit.createConsumerChannel();
      }
    });
  });

  describe('consumidor de notificaciones', () => {
    const memoryDeps = () => {
      const processed = new Set<string>();
      const sent: Array<{ recipients: string[]; subject: string }> = [];
      const deps: NotificationDeps = {
        enqueueEmails: async (recipients, subject) => { sent.push({ recipients, subject }); },
        wasProcessed: async (id) => processed.has(id),
        markProcessed: async (id) => { processed.add(id); }
      };
      return { deps, sent };
    };

    it('debe encolar el correo del evento una sola vez aunque el broker lo entregue repetido', async () => {
      const { deps, sent } = memoryDeps();
      const { channel } = await startNotificationConsumer(deps);
      try {
        const event = taskCreated({ recipients: ['a@test.local', 'b@test.local'] });
        await EventPublisher.publishTaskCreated(event);
        await EventPublisher.publishTaskCreated(event);
        await EventPublisher.publishTaskCreated(taskCreated({ eventId: newEventId(), recipients: ['c@test.local'] }));
        await until(() => sent.length, (count) => count >= 2);
        await new Promise((resolve) => setTimeout(resolve, 300));

        expect(sent.map((item) => item.recipients)).to.deep.equal([['a@test.local', 'b@test.local'], ['c@test.local']]);
        expect(sent[0].subject).to.equal('Nueva tarea creada: Diseñar DER');
      } finally {
        await channel.close();
      }
    });

    it('debe confirmar y no enviar correos para los eventos de estado y asignación', async () => {
      const { deps, sent } = memoryDeps();
      const { channel } = await startNotificationConsumer(deps);
      try {
        await EventPublisher.publish(ROUTING_KEYS.taskStatusChanged, { eventId: newEventId() });
        await new Promise((resolve) => setTimeout(resolve, 300));

        expect(sent).to.deep.equal([]);
        expect((await probe.checkQueue(messagingNames().notificationQueue)).messageCount).to.equal(0);
      } finally {
        await channel.close();
      }
    });

    it('debe enviar a la cola de mensajes muertos un mensaje inválido sin reintentarlo', async () => {
      const { deps, sent } = memoryDeps();
      const { channel } = await startNotificationConsumer(deps);
      const eventId = newEventId();
      try {
        probe.publish(messagingNames().exchange, ROUTING_KEYS.taskCreated, Buffer.from('{esto no es json'), { messageId: eventId, persistent: true });
        const dead = await until(async () => probe.get(messagingNames().deadLetterQueue, { noAck: true }), (message) => message !== false);

        expect(dead).to.not.equal(false);
        expect((dead as GetMessage).properties.messageId).to.equal(eventId);
        expect(sent).to.deep.equal([]);
      } finally {
        await channel.close();
      }
    });
  });

  describe('reintentos y cola de mensajes muertos', () => {
    const run = async (handler: (attempt: number) => Promise<void>, maxRetries: number) => {
      const queue = `${prefix}retry_probe`;
      const channel = await rabbit.createConsumerChannel();
      await channel.assertQueue(queue, { durable: true, arguments: { 'x-dead-letter-exchange': messagingNames().deadLetterExchange } });
      await channel.purgeQueue(queue);
      let attempts = 0;
      const keys: string[] = [];
      const tag = await consumeWithRetry(channel, messagingNames().exchange, async (routingKey) => { keys.push(routingKey); attempts++; await handler(attempts); }, {
        queue, pattern: 'retry.probe', prefetch: 1, maxRetries, retryBaseDelayMs: 10, logLabel: 'Prueba'
      });
      const messageId = newEventId();
      probe.publish(messagingNames().exchange, 'retry.probe', Buffer.from('{}'), { messageId, persistent: true });
      return { channel, tag, messageId, keys, attempts: () => attempts };
    };

    beforeEach(() => {
      sinon.stub(console, 'error');
    });

    afterEach(() => {
      (console.error as sinon.SinonStub).restore();
    });

    const deadLetter = (messageId: string) => until(async () => {
      const message = await probe.get(messagingNames().deadLetterQueue, { noAck: true });
      return message && message.properties.messageId === messageId ? message : false;
    }, (message) => message !== false, 5000);

    it('debe reintentar los fallos transitorios y terminar confirmando el mensaje', async () => {
      const job = await run(async (attempt) => { if (attempt < 3) throw new Error('fallo temporal'); }, 3);
      try {
        await until(() => job.attempts(), (count) => count >= 3);
        await new Promise((resolve) => setTimeout(resolve, 200));

        expect(job.attempts()).to.equal(3);
        expect(job.keys).to.deep.equal(['retry.probe', 'retry.probe', 'retry.probe']);
        expect((await probe.checkQueue(`${prefix}retry_probe`)).messageCount).to.equal(0);
      } finally {
        await job.channel.close();
      }
    });

    it('debe mandar a la cola de mensajes muertos tras agotar los reintentos, con el contador en la cabecera', async () => {
      const job = await run(async () => { throw new Error('siempre falla'); }, 2);
      try {
        const dead = await deadLetter(job.messageId);

        expect(dead).to.not.equal(false);
        expect(job.attempts()).to.equal(3);
        expect((dead as GetMessage).properties.headers?.['x-retry-count']).to.equal(2);
        expect((dead as GetMessage).properties.headers?.['x-original-routing-key']).to.equal('retry.probe');
      } finally {
        await job.channel.close();
      }
    });

    it('no debe reintentar los errores permanentes', async () => {
      const job = await run(async () => { throw new PermanentMessageError('mensaje inválido'); }, 3);
      try {
        const dead = await deadLetter(job.messageId);
        expect(dead).to.not.equal(false);
        expect(job.attempts()).to.equal(1);
      } finally {
        await job.channel.close();
      }
    });
  });

  describe('consumidor de auditoría', () => {
    it('debe registrar todos los eventos, incluso los que no son JSON, y deduplicar por messageId', async () => {
      const engine = new SimpleLogEngine(path.join(directory, 'audit.log'));
      const { channel } = await startAuditConsumer(engine);
      try {
        const created = taskCreated();
        await EventPublisher.publishTaskCreated(created);
        await EventPublisher.publishTaskCreated(created);
        await EventPublisher.publish('task.event.status_changed', { eventId: 'evt-status', from: 'a', to: 'b' });
        probe.publish(messagingNames().exchange, 'otro.sistema', Buffer.from('texto plano'), { persistent: true });
        await until(() => engine.size, (size) => size >= 3);

        const record = JSON.parse((await engine.get(created.eventId)) as string) as AuditRecord;
        expect(record.routingKey).to.equal('task.event.created');
        expect((record.event as any).taskId).to.equal('t-1');
        expect(JSON.parse((await engine.get('evt-status')) as string).routingKey).to.equal('task.event.status_changed');
        expect(engine.size).to.equal(3);
      } finally {
        await channel.close();
        engine.close();
      }
    });
  });

  describe('integración con la API', () => {
    const create = (body: object = {}) => request(app).post('/api/tasks').set(auth()).send({ name: `Rabbit ${++counter}`, project_id: projectId, ...body });

    it('debe publicar la creación con destinatarios y correo del asignado, sin envío directo', async () => {
      const received = await collect(probeName(), '#');
      const res = await create({ user_id: member.userId });
      await until(() => received.length, (count) => count >= 1);

      expect(res.status).to.equal(201);
      const message = received.find((item) => item.fields.routingKey === 'task.event.created') as ConsumeMessage;
      const event = JSON.parse(message.content.toString());
      expect(event).to.include({ taskId: res.body.data.task_id, title: res.body.data.name, projectId, assignedToEmail: member.email });
      expect(event.recipients).to.deep.equal([member.email]);
      expect(event.actorId).to.be.a('string');
      expect(enqueue.called).to.equal(false);
    });

    it('debe volver al envío directo si el broker no está disponible, sin perder el correo', async () => {
      await rabbit.close();
      useBroker(BAD_URL);
      try {
        const res = await create();
        expect(res.status).to.equal(201);
        expect(enqueue.calledOnce).to.equal(true);
        expect(enqueue.firstCall.args[0]).to.deep.equal([member.email]);
      } finally {
        useBroker(BROKER_URL);
        await rabbit.connect();
        probe = await rabbit.createConsumerChannel();
      }
    });

    it('no debe tocar el broker cuando RABBITMQ_URL no está definido', async () => {
      await rabbit.close();
      useBroker(undefined);
      try {
        const res = await create();
        expect(res.status).to.equal(201);
        expect(enqueue.calledOnce).to.equal(true);
        expect(rabbit.isConnected()).to.equal(false);
      } finally {
        useBroker(BROKER_URL);
        await rabbit.connect();
        probe = await rabbit.createConsumerChannel();
      }
    });

    it('debe publicar el cambio de estado y la asignación, y mantener sus correos directos', async () => {
      const received = await collect(probeName(), '#');
      const created = (await create()).body.data;
      enqueue.resetHistory();

      await request(app).put(`/api/tasks/${created.task_id}`).set(auth()).send({ name: created.name, project_id: projectId, status: 'In-Progress' });
      await request(app).put(`/api/tasks/${created.task_id}`).set(auth()).send({ name: created.name, project_id: projectId, user_id: member.userId });
      await until(() => received.map((item) => item.fields.routingKey), (keys) => keys.includes('task.event.status_changed') && keys.includes('task.event.assigned'));

      const status = JSON.parse((received.find((item) => item.fields.routingKey === 'task.event.status_changed') as ConsumeMessage).content.toString());
      const assigned = JSON.parse((received.find((item) => item.fields.routingKey === 'task.event.assigned') as ConsumeMessage).content.toString());
      expect(status).to.include({ taskId: created.task_id, from: 'Not-Started', to: 'In-Progress', projectId });
      expect(assigned).to.include({ taskId: created.task_id, from: null, to: member.userId });
      expect(enqueue.callCount).to.equal(2);
    });
  });
});
