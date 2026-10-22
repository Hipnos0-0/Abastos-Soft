// tests/unit/messaging_handlers.test.ts
import fs from 'fs';
import os from 'os';
import path from 'path';
import { expect } from 'chai';
import sinon from 'sinon';
import { handleNotificationEvent, NotificationDeps } from '../../src/messaging/notification_consumer';
import { handleAuditEvent, AuditRecord } from '../../src/messaging/audit_consumer';
import { PermanentMessageError } from '../../src/messaging/consumer_support';
import { messagingNames, rabbitEnabled } from '../../src/messaging/rabbitmq_connection';
import { DomainEvents } from '../../src/messaging/domain_events';
import { EventPublisher } from '../../src/messaging/event_publisher';
import { RabbitTaskEvents } from '../../src/adapters/tasks/rabbit_task_events';
import { ProjectMembersStrategy } from '../../src/notifications/recipient_strategies';
import { SimpleLogEngine } from '../../src/engines/simple_log_engine';
import { Task } from '../../src/domain/task';

const event = (overrides: object = {}) => ({
  eventId: 'evt-1', taskId: 't-1', title: 'Diseñar DER', projectId: 'p-1', assignedToEmail: 'dev@test.local',
  createdAt: '2026-10-22T10:00:00.000Z', actorId: 'actor', recipients: ['a@test.local', 'b@test.local'], ...overrides
});
const body = (value: unknown) => Buffer.from(typeof value === 'string' ? value : JSON.stringify(value));

describe('Pruebas con stubs: mensajería (manejadores, nombres y publicación)', () => {
  afterEach(() => {
    sinon.restore();
    delete process.env.RABBITMQ_URL;
    delete process.env.RABBITMQ_PREFIX;
  });

  describe('configuración', () => {
    it('debe activarse solo cuando RABBITMQ_URL está definido', () => {
      expect(rabbitEnabled()).to.equal(false);
      process.env.RABBITMQ_URL = 'amqp://localhost';
      expect(rabbitEnabled()).to.equal(true);
    });

    it('debe aplicar el prefijo a todos los nombres de exchange y colas', () => {
      expect(messagingNames().exchange).to.equal('pms_events_exchange');
      process.env.RABBITMQ_PREFIX = 'test_';
      expect(messagingNames()).to.deep.equal({
        exchange: 'test_pms_events_exchange',
        deadLetterExchange: 'test_pms_events_dlx',
        deadLetterQueue: 'test_pms_events_dead_letter',
        notificationQueue: 'test_notification_service_queue',
        auditQueue: 'test_audit_service_queue'
      });
    });
  });

  describe('manejador de notificaciones', () => {
    let deps: NotificationDeps;
    let enqueue: sinon.SinonStub;
    let markProcessed: sinon.SinonStub;
    let wasProcessed: sinon.SinonStub;

    beforeEach(() => {
      enqueue = sinon.stub().resolves();
      markProcessed = sinon.stub().resolves();
      wasProcessed = sinon.stub().resolves(false);
      deps = { enqueueEmails: enqueue, markProcessed, wasProcessed };
    });

    const failure = async (routingKey: string, payload: Buffer): Promise<unknown> => {
      try {
        await handleNotificationEvent(routingKey, payload, deps);
      } catch (error) {
        return error;
      }
      return undefined;
    };

    it('debe encolar un correo por destinatario con el título escapado y marcar el evento', async () => {
      await handleNotificationEvent('task.event.created', body(event({ title: '<b>Hack</b>' })), deps);

      expect(enqueue.calledOnce).to.equal(true);
      expect(enqueue.firstCall.args[0]).to.deep.equal(['a@test.local', 'b@test.local']);
      expect(enqueue.firstCall.args[1]).to.equal('Nueva tarea creada: <b>Hack</b>');
      expect(enqueue.firstCall.args[2]).to.include('&lt;b&gt;Hack&lt;/b&gt;').and.not.include('<b>Hack</b>');
      expect(markProcessed.calledOnceWithExactly('evt-1')).to.equal(true);
    });

    it('debe ignorar los demás eventos, cuyos correos se envían por la vía directa', async () => {
      for (const key of ['task.event.status_changed', 'task.event.assigned', 'otro.evento']) {
        await handleNotificationEvent(key, body('esto ni se lee'), deps);
      }
      expect(enqueue.called).to.equal(false);
    });

    it('no debe reenviar un evento ya procesado', async () => {
      wasProcessed.resolves(true);
      await handleNotificationEvent('task.event.created', body(event()), deps);
      expect(enqueue.called).to.equal(false);
      expect(markProcessed.called).to.equal(false);
    });

    it('no debe encolar ni marcar nada cuando no hay destinatarios', async () => {
      await handleNotificationEvent('task.event.created', body(event({ recipients: [] })), deps);
      expect(enqueue.called).to.equal(false);
      expect(wasProcessed.called).to.equal(false);
    });

    it('no debe marcar el evento como procesado si falla el encolado, para que el reintento funcione', async () => {
      enqueue.rejects(new Error('Redis caído'));
      const error = await failure('task.event.created', body(event()));

      expect((error as Error).message).to.equal('Redis caído');
      expect(error).to.not.be.instanceOf(PermanentMessageError);
      expect(markProcessed.called).to.equal(false);
    });

    it('debe tratar como permanentes los mensajes inválidos, sin reintentos', async () => {
      const invalid: Buffer[] = [
        body('{no es json'), body('null'), body('"texto"'), body({}),
        body(event({ eventId: '' })), body(event({ title: 5 })), body(event({ recipients: 'a@test.local' })), body(event({ recipients: [1] }))
      ];
      for (const payload of invalid) {
        expect(await failure('task.event.created', payload), payload.toString()).to.be.instanceOf(PermanentMessageError);
      }
      expect(enqueue.called).to.equal(false);
    });
  });

  describe('manejador de auditoría', () => {
    let directory: string;
    let engine: SimpleLogEngine;

    beforeEach(() => {
      sinon.stub(console, 'log');
      directory = fs.mkdtempSync(path.join(os.tmpdir(), 'pms-audit-'));
      engine = new SimpleLogEngine(path.join(directory, 'audit.log'));
    });

    afterEach(() => {
      engine.close();
      fs.rmSync(directory, { recursive: true, force: true });
    });

    const stored = async (key: string): Promise<AuditRecord | null> => {
      const value = await engine.get(key);
      return value === null ? null : JSON.parse(value);
    };

    it('debe guardar el evento completo con su clave de enrutamiento usando el messageId', async () => {
      await handleAuditEvent('task.event.created', body(event()), 'msg-1', engine);
      const record = (await stored('msg-1')) as AuditRecord;

      expect(record.routingKey).to.equal('task.event.created');
      expect((record.event as any).taskId).to.equal('t-1');
      expect(new Date(record.receivedAt).toISOString()).to.equal(record.receivedAt);
    });

    it('debe usar el eventId cuando el mensaje no trae messageId', async () => {
      await handleAuditEvent('task.event.assigned', body(event({ eventId: 'evt-9' })), undefined, engine);
      expect(await stored('evt-9')).to.not.equal(null);
    });

    it('debe auditar también los mensajes que no son JSON, sin perderlos', async () => {
      await handleAuditEvent('raro', body('texto plano'), undefined, engine);
      expect(engine.size).to.equal(1);
      const [key] = (fs.readFileSync(path.join(directory, 'audit.log'), 'utf8').split('\n')[0].match(/"key":"(raw:[^"]+)"/) as RegExpMatchArray).slice(1);
      expect(((await stored(key)) as AuditRecord).event).to.deep.equal({ raw: 'texto plano' });
    });

    it('debe ser idempotente: la misma entrega repetida no duplica el registro', async () => {
      await handleAuditEvent('task.event.created', body(event()), 'msg-1', engine);
      await handleAuditEvent('task.event.created', body(event()), 'msg-1', engine);
      expect(engine.size).to.equal(1);
    });
  });

  describe('eventos de dominio', () => {
    const task = { task_id: 't-1', name: 'Tarea', project_id: 'p-1' };

    it('no debe publicar nada cuando RabbitMQ no está configurado', async () => {
      const publish = sinon.stub(EventPublisher, 'publish').resolves(true);
      await DomainEvents.taskStatusChanged(task, 'Not-Started', 'In-Progress', 'actor');
      await DomainEvents.taskAssigned(task, null, 'user', 'actor');
      expect(publish.called).to.equal(false);
    });

    it('debe publicar el cambio de estado y la asignación con su clave de enrutamiento', async () => {
      process.env.RABBITMQ_URL = 'amqp://localhost';
      const publish = sinon.stub(EventPublisher, 'publish').resolves(true);

      await DomainEvents.taskStatusChanged(task, 'Not-Started', 'In-Progress', 'actor');
      await DomainEvents.taskAssigned(task, null, 'user', 'actor');

      expect(publish.firstCall.args[0]).to.equal('task.event.status_changed');
      expect(publish.firstCall.args[1]).to.include({ taskId: 't-1', title: 'Tarea', projectId: 'p-1', from: 'Not-Started', to: 'In-Progress', actorId: 'actor' });
      expect(publish.secondCall.args[0]).to.equal('task.event.assigned');
      expect(publish.secondCall.args[1]).to.include({ from: null, to: 'user' });
      expect(publish.firstCall.args[1].eventId).to.not.equal(publish.secondCall.args[1].eventId);
    });
  });

  describe('RabbitTaskEvents (con respaldo directo)', () => {
    const task = Task.restore({
      id: 't-1', name: 'Tarea', description: null, projectId: 'p-1', assignedUserId: null, estimatedStart: null, estimatedEnd: null,
      actualStart: null, actualEnd: null, priority: 'Medium' as any, status: 'Not-Started' as any, createdAt: new Date('2026-10-22T10:00:00Z'), updatedAt: null
    });
    let fallback: sinon.SinonStub;

    beforeEach(() => {
      fallback = sinon.stub().resolves();
      sinon.stub(console, 'error');
    });

    it('debe publicar el evento con los destinatarios y no usar el respaldo si el broker confirma', async () => {
      sinon.stub(ProjectMembersStrategy.prototype, 'resolve').resolves(['a@test.local']);
      const publish = sinon.stub(EventPublisher, 'publishTaskCreated').resolves(true);

      await new RabbitTaskEvents({ taskCreated: fallback }).taskCreated(task, 'actor');

      expect(publish.calledOnce).to.equal(true);
      expect(publish.firstCall.args[0]).to.include({ taskId: 't-1', title: 'Tarea', projectId: 'p-1', actorId: 'actor', assignedToEmail: null });
      expect(publish.firstCall.args[0].recipients).to.deep.equal(['a@test.local']);
      expect(fallback.called).to.equal(false);
    });

    it('debe usar el envío directo si el broker no confirma el evento', async () => {
      sinon.stub(ProjectMembersStrategy.prototype, 'resolve').resolves(['a@test.local']);
      sinon.stub(EventPublisher, 'publishTaskCreated').resolves(false);

      await new RabbitTaskEvents({ taskCreated: fallback }).taskCreated(task, 'actor');
      expect(fallback.calledOnceWithExactly(task, 'actor')).to.equal(true);
    });

    it('debe usar el envío directo si no se pueden resolver los destinatarios', async () => {
      sinon.stub(ProjectMembersStrategy.prototype, 'resolve').rejects(new Error('BD caída'));
      const publish = sinon.stub(EventPublisher, 'publishTaskCreated').resolves(true);

      await new RabbitTaskEvents({ taskCreated: fallback }).taskCreated(task, 'actor');
      expect(publish.called).to.equal(false);
      expect(fallback.calledOnce).to.equal(true);
    });
  });
});
