// tests/integration/attachments.test.ts
import { promises as fs } from 'fs';
import path from 'path';
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { testState } from '../helpers/state';
import { NotificationUtil } from '../../src/utils/notification_util';
import { getStorage } from '../../src/storage/storage_factory';
import { randomUUID } from 'crypto';
import { AttachmentMeta, AttachmentService, MAX_FILE_BYTES, MAX_FILES_PER_TASK } from '../../src/components/tasks/attachments';

const uploadDir = () => process.env.LOCAL_UPLOAD_DIR as string;

const countFiles = async (dir = uploadDir()): Promise<number> => {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
    return entries.filter((entry) => entry.isFile()).length;
  } catch {
    return 0;
  }
};

const PDF = (marker = 'CONTENIDO-SECRETO') => Buffer.from(`%PDF-1.4\n${marker}\n`);

describe('Pruebas de integración: archivos adjuntos de tareas', () => {
  let token: string;
  let reader: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let taskCounter = 0;
  let enqueue: sinon.SinonStub;

  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const newTask = async (): Promise<string> => {
    const res = await request(app).post('/api/tasks').set(auth()).send({ name: `Tarea adjuntos ${++taskCounter}`, project_id: projectId });
    return res.body.data.task_id;
  };
  const upload = (taskId: string, content: Buffer, filename = 'informe.pdf', field = 'file', as = token) =>
    request(app).post(`/api/tasks/${taskId}/attachments`).set(auth(as)).attach(field, content, { filename });

  before(async () => {
    token = await adminToken();
    reader = await createRoleAndUser(token, 'lectoradj', 'get_details_task');
    const project = await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Adjuntos', user_ids: [reader.userId] });
    projectId = project.body.data.project_id;
  });

  beforeEach(() => {
    enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
  });

  afterEach(() => {
    sinon.restore();
  });

  after(async () => {
    await request(app).delete(`/api/projects/${projectId}`).set(auth());
    await request(app).delete(`/api/users/${reader.userId}`).set(auth());
    await request(app).delete(`/api/roles/${reader.roleId}`).set(auth());
  });

  describe('subida', () => {
    it('debe guardar el archivo y devolver sus datos públicos, sin la clave de almacenamiento', async () => {
      const taskId = await newTask();
      const res = await upload(taskId, PDF());

      expect(res.status).to.equal(201);
      expect(res.body.data).to.include({ name: 'informe.pdf', contentType: 'application/pdf', uploadedBy: testState.adminUserId });
      expect(res.body.data.size).to.equal(PDF().length);
      expect(res.body.data.id).to.match(/^[0-9a-f-]{36}$/);
      expect(res.body.data).to.not.have.property('key');
    });

    it('debe guardar el contenido cifrado en reposo', async () => {
      const taskId = await newTask();
      const res = await upload(taskId, PDF('CONTENIDO-SECRETO-ADJUNTO'));
      const stored = await fs.readFile(path.join(uploadDir(), 'tasks', taskId, `${res.body.data.id}.pdf`));

      expect(stored.subarray(0, 4).toString()).to.equal('PMS1');
      expect(stored.toString('latin1')).to.not.include('CONTENIDO-SECRETO-ADJUNTO');
    });

    it('debe notificar a los miembros del proyecto, excepto a quien subió el archivo', async () => {
      const taskId = await newTask();
      enqueue.resetHistory();
      await upload(taskId, PDF(), 'plano <1>.pdf');

      expect(enqueue.calledOnce).to.equal(true);
      const [recipients, subject, html] = enqueue.firstCall.args;
      expect(recipients).to.deep.equal([reader.email]);
      expect(subject).to.match(/^Nuevo archivo en: Tarea adjuntos \d+$/);
      expect(html).to.include('plano &lt;1&gt;.pdf');
    });

    it('debe conservar los caracteres UTF-8 del nombre', async () => {
      const res = await upload(await newTask(), PDF(), 'Informe ñandú.pdf');
      expect(res.body.data.name).to.equal('Informe ñandú.pdf');
    });

    it('debe ignorar rutas en el nombre y no usarlas para guardar el archivo', async () => {
      const taskId = await newTask();
      const res = await upload(taskId, PDF(), '../../evil.pdf');

      expect(res.status).to.equal(201);
      expect(res.body.data.name).to.equal('evil.pdf');
      const stored = await fs.readdir(path.join(uploadDir(), 'tasks', taskId));
      expect(stored).to.deep.equal([`${res.body.data.id}.pdf`]);
    });

    it('debe rechazar extensiones no permitidas con 415 sin guardar nada', async () => {
      const taskId = await newTask();
      const before = await countFiles();

      expect((await upload(taskId, PDF(), 'programa.exe')).status).to.equal(415);
      expect((await upload(taskId, PDF(), 'pagina.html')).status).to.equal(415);
      expect(await countFiles()).to.equal(before);
    });

    it('debe rechazar un contenido que no corresponde a la extensión', async () => {
      const taskId = await newTask();
      const res = await upload(taskId, Buffer.from('esto no es un pdf'), 'falso.pdf');

      expect(res.status).to.equal(415);
      expect(res.body.message).to.include('no corresponde');
    });

    it('debe rechazar un archivo vacío con 400', async () => {
      expect((await upload(await newTask(), Buffer.alloc(0), 'vacio.txt')).status).to.equal(400);
    });

    it('debe rechazar un archivo mayor al límite con 413', async () => {
      const taskId = await newTask();
      const res = await upload(taskId, Buffer.alloc(MAX_FILE_BYTES + 1, 0x61), 'grande.txt');

      expect(res.status).to.equal(413);
      expect(res.body.message).to.include('5 MB');
      expect(await fs.readdir(path.join(uploadDir(), 'tasks', taskId)).catch(() => [])).to.have.lengthOf(0);
    });

    it('debe responder 400 cuando no se envía archivo o el campo tiene otro nombre', async () => {
      const taskId = await newTask();
      const noFile = await request(app).post(`/api/tasks/${taskId}/attachments`).set(auth()).field('nota', 'sin archivo');
      const wrongField = await upload(taskId, PDF(), 'a.pdf', 'otro');
      const json = await request(app).post(`/api/tasks/${taskId}/attachments`).set(auth()).send({ file: 'texto' });

      expect(noFile.status).to.equal(400);
      expect(noFile.body.message).to.include('campo "file"');
      expect(wrongField.status).to.equal(400);
      expect(json.status).to.equal(400);
    });

    it('debe responder 404 si la tarea no existe, sin guardar archivos', async () => {
      const before = await countFiles();
      const res = await upload('99999999-9999-4999-8999-999999999999', PDF());

      expect(res.status).to.equal(404);
      expect(await countFiles()).to.equal(before);
      expect((await request(app).post('/api/tasks/abc/attachments').set(auth())).status).to.equal(404);
    });

    it('debe exigir el permiso edit_task y un token válido', async () => {
      const taskId = await newTask();
      expect((await upload(taskId, PDF(), 'a.pdf', 'file', reader.token)).status).to.equal(403);
      expect((await request(app).post(`/api/tasks/${taskId}/attachments`).attach('file', PDF(), { filename: 'a.pdf' })).status).to.equal(401);
    });

    it('debe limitar la cantidad de archivos por tarea y no dejar huérfano el que sobra', async () => {
      const taskId = await newTask();
      for (let i = 0; i < MAX_FILES_PER_TASK; i++) {
        expect((await upload(taskId, PDF(`archivo ${i}`), `a${i}.pdf`)).status).to.equal(201);
      }

      const extra = await upload(taskId, PDF('sobrante'), 'sobrante.pdf');
      expect(extra.status).to.equal(409);
      expect(await fs.readdir(path.join(uploadDir(), 'tasks', taskId))).to.have.lengthOf(MAX_FILES_PER_TASK);
    });

    it('debe serializar las modificaciones de los adjuntos de una misma tarea para no perder metadatos', async () => {
      const taskId = await newTask();
      const service = new AttachmentService(getStorage());
      const add = (name: string) => (service as any).mutate(taskId, async (current: AttachmentMeta[]) => {
        await new Promise((resolve) => setTimeout(resolve, 120));
        const meta: AttachmentMeta = {
          id: randomUUID(), key: `tasks/${taskId}/${name}.pdf`, name, size: 1,
          contentType: 'application/pdf', uploadedAt: new Date().toISOString(), uploadedBy: testState.adminUserId
        };
        return { next: [...current, meta], result: name };
      });

      await Promise.all([add('a.pdf'), add('b.pdf'), add('c.pdf')]);

      const listed = await service.list(taskId);
      expect(listed.map((item) => item.name).sort()).to.deep.equal(['a.pdf', 'b.pdf', 'c.pdf']);
    });

    it('debe respetar el límite aunque las subidas lleguen al mismo tiempo, sin perder metadatos', async () => {
      const taskId = await newTask();
      const responses = await Promise.all(
        Array.from({ length: MAX_FILES_PER_TASK + 2 }, (_, i) => upload(taskId, PDF(`simultáneo ${i}`), `s${i}.pdf`))
      );
      const statuses = responses.map((response) => response.status).sort();

      expect(statuses.filter((status) => status === 201)).to.have.lengthOf(MAX_FILES_PER_TASK);
      expect(statuses.filter((status) => status === 409)).to.have.lengthOf(2);
      const listed = (await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth())).body.data;
      expect(listed).to.have.lengthOf(MAX_FILES_PER_TASK);
      expect(await fs.readdir(path.join(uploadDir(), 'tasks', taskId))).to.have.lengthOf(MAX_FILES_PER_TASK);
    });

    it('debe responder 500 sin detalles y sin guardar metadatos cuando falla el almacenamiento', async () => {
      const taskId = await newTask();
      sinon.stub(getStorage(), 'upload').rejects(new Error('disco lleno en /secreto'));
      sinon.stub(console, 'error');

      const res = await upload(taskId, PDF());

      expect(res.status).to.equal(500);
      expect(JSON.stringify(res.body)).to.not.include('secreto');
      sinon.restore();
      enqueue = sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
      expect((await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth())).body.data).to.have.lengthOf(0);
    });
  });

  describe('consulta y descarga', () => {
    let taskId: string;
    let fileId: string;
    const content = PDF('CONTENIDO PARA DESCARGAR');

    before(async () => {
      taskId = await newTask();
      fileId = (await upload(taskId, content, 'Informe ñandú.pdf')).body.data.id;
    });

    it('debe listar los archivos de la tarea', async () => {
      const res = await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth());

      expect(res.status).to.equal(200);
      expect(res.body.data).to.have.lengthOf(1);
      expect(res.body.data[0]).to.include({ id: fileId, name: 'Informe ñandú.pdf' });
      expect(res.body.data[0]).to.not.have.property('key');
    });

    it('debe mostrar los adjuntos en la tarea sin exponer supported_files ni claves', async () => {
      const detail = await request(app).get(`/api/tasks/${taskId}`).set(auth());
      const list = await request(app).get(`/api/tasks?project_id=${projectId}&limit=100`).set(auth());

      expect(detail.body.data).to.not.have.property('supported_files');
      expect(detail.body.data.attachments).to.have.lengthOf(1);
      expect(detail.body.data.attachments[0]).to.not.have.property('key');
      expect(JSON.stringify(list.body)).to.not.include('"supported_files"').and.not.include('"key"');
    });

    it('debe descargar el contenido original con cabeceras seguras', async () => {
      const res = await request(app).get(`/api/tasks/${taskId}/attachments/${fileId}`).set(auth()).buffer(true).parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (chunk) => chunks.push(chunk));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });

      expect(res.status).to.equal(200);
      expect(Buffer.compare(res.body, content)).to.equal(0);
      expect(res.headers['content-type']).to.equal('application/pdf');
      expect(res.headers['content-disposition']).to.include('attachment;')
        .and.include('filename="Informe__and_.pdf"').and.include("filename*=UTF-8''Informe%20%C3%B1and%C3%BA.pdf");
      expect(res.headers['x-content-type-options']).to.equal('nosniff');
    });

    it('debe permitir leer y descargar a un rol con get_details_task, pero no borrar', async () => {
      expect((await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth(reader.token))).status).to.equal(200);
      expect((await request(app).get(`/api/tasks/${taskId}/attachments/${fileId}`).set(auth(reader.token))).status).to.equal(200);
      expect((await request(app).delete(`/api/tasks/${taskId}/attachments/${fileId}`).set(auth(reader.token))).status).to.equal(403);
    });

    it('debe exigir autenticación para listar y descargar', async () => {
      expect((await request(app).get(`/api/tasks/${taskId}/attachments`)).status).to.equal(401);
      expect((await request(app).get(`/api/tasks/${taskId}/attachments/${fileId}`)).status).to.equal(401);
    });

    it('debe responder 404 para tareas, archivos o identificadores inexistentes o inválidos', async () => {
      expect((await request(app).get('/api/tasks/99999999-9999-4999-8999-999999999999/attachments').set(auth())).status).to.equal(404);
      expect((await request(app).get(`/api/tasks/${taskId}/attachments/99999999-9999-4999-8999-999999999999`).set(auth())).status).to.equal(404);
      expect((await request(app).get(`/api/tasks/${taskId}/attachments/no-es-uuid`).set(auth())).status).to.equal(404);
      expect((await request(app).get('/api/tasks/no-es-uuid/attachments').set(auth())).status).to.equal(404);
    });

    it('no debe permitir descargar un archivo de otra tarea usando su identificador', async () => {
      const otherTask = await newTask();
      expect((await request(app).get(`/api/tasks/${otherTask}/attachments/${fileId}`).set(auth())).status).to.equal(404);
    });

    it('debe responder 404 si el archivo desapareció del almacenamiento', async () => {
      const lostTask = await newTask();
      const lost = (await upload(lostTask, PDF('se perderá'), 'perdido.pdf')).body.data.id;
      await fs.rm(path.join(uploadDir(), 'tasks', lostTask, `${lost}.pdf`));

      const res = await request(app).get(`/api/tasks/${lostTask}/attachments/${lost}`).set(auth());
      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('El archivo ya no está disponible');
    });

    it('debe detectar un archivo alterado en el almacenamiento y no entregarlo', async () => {
      const dirtyTask = await newTask();
      const dirty = (await upload(dirtyTask, PDF('íntegro'), 'alterado.pdf')).body.data.id;
      const file = path.join(uploadDir(), 'tasks', dirtyTask, `${dirty}.pdf`);
      const bytes = await fs.readFile(file);
      bytes[bytes.length - 1] ^= 0xff;
      await fs.writeFile(file, bytes);
      sinon.stub(console, 'error');

      const res = await request(app).get(`/api/tasks/${dirtyTask}/attachments/${dirty}`).set(auth());
      expect(res.status).to.equal(500);
      expect(res.body.message).to.equal('Error interno del servidor');
    });
  });

  describe('integridad de los metadatos', () => {
    it('no debe permitir que el cliente escriba supported_files al crear o actualizar una tarea', async () => {
      const forged = JSON.stringify([{
        id: '11111111-1111-4111-8111-111111111111', key: 'tasks/ajena/archivo.pdf', name: 'robado.pdf',
        size: 1, contentType: 'application/pdf', uploadedAt: '2026-01-01T00:00:00.000Z', uploadedBy: 'x'
      }]);
      const created = await request(app).post('/api/tasks').set(auth())
        .send({ name: 'Tarea con adjunto falso', project_id: projectId, supported_files: forged });
      const taskId = created.body.data.task_id;

      expect(created.body.data.attachments).to.deep.equal([]);

      await request(app).put(`/api/tasks/${taskId}`).set(auth()).send({ name: 'Tarea con adjunto falso', project_id: projectId, supported_files: forged });
      expect((await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth())).body.data).to.deep.equal([]);
    });

    it('debe conservar los adjuntos al actualizar otros datos de la tarea', async () => {
      const taskId = await newTask();
      await upload(taskId, PDF(), 'a.pdf');
      const updated = await request(app).put(`/api/tasks/${taskId}`).set(auth())
        .send({ name: `Renombrada ${taskId.slice(0, 8)}`, project_id: projectId, priority: 'High' });

      expect(updated.status).to.equal(200);
      expect(updated.body.data.attachments).to.have.lengthOf(1);
    });
  });

  describe('eliminación', () => {
    it('debe eliminar un archivo de la lista y del almacenamiento', async () => {
      const taskId = await newTask();
      const fileId = (await upload(taskId, PDF(), 'borrar.pdf')).body.data.id;
      const file = path.join(uploadDir(), 'tasks', taskId, `${fileId}.pdf`);

      expect((await request(app).delete(`/api/tasks/${taskId}/attachments/${fileId}`).set(auth())).status).to.equal(200);
      expect((await request(app).get(`/api/tasks/${taskId}/attachments`).set(auth())).body.data).to.have.lengthOf(0);
      expect(await fs.access(file).then(() => true, () => false)).to.equal(false);
      expect((await request(app).delete(`/api/tasks/${taskId}/attachments/${fileId}`).set(auth())).status).to.equal(404);
    });

    it('debe responder 404 al borrar un archivo con identificador inválido', async () => {
      const taskId = await newTask();
      expect((await request(app).delete(`/api/tasks/${taskId}/attachments/abc`).set(auth())).status).to.equal(404);
    });

    it('debe eliminar los archivos al borrar la tarea', async () => {
      const taskId = await newTask();
      await upload(taskId, PDF('uno'), 'uno.pdf');
      await upload(taskId, PDF('dos'), 'dos.pdf');
      expect(await fs.readdir(path.join(uploadDir(), 'tasks', taskId))).to.have.lengthOf(2);

      expect((await request(app).delete(`/api/tasks/${taskId}`).set(auth())).status).to.equal(200);
      expect(await fs.readdir(path.join(uploadDir(), 'tasks', taskId)).catch(() => [])).to.have.lengthOf(0);
    });

    it('debe eliminar los archivos de todas las tareas al borrar el proyecto', async () => {
      const project = await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto con archivos' });
      const ownProject = project.body.data.project_id;
      const first = (await request(app).post('/api/tasks').set(auth()).send({ name: 'Tarea archivos A', project_id: ownProject })).body.data.task_id;
      const second = (await request(app).post('/api/tasks').set(auth()).send({ name: 'Tarea archivos B', project_id: ownProject })).body.data.task_id;
      await upload(first, PDF('a'), 'a.pdf');
      await upload(second, PDF('b'), 'b.pdf');

      expect((await request(app).delete(`/api/projects/${ownProject}`).set(auth())).status).to.equal(200);
      for (const id of [first, second]) {
        expect(await fs.readdir(path.join(uploadDir(), 'tasks', id)).catch(() => [])).to.have.lengthOf(0);
      }
    });

    it('debe borrar la tarea aunque falle la eliminación de sus archivos', async () => {
      const taskId = await newTask();
      await upload(taskId, PDF(), 'a.pdf');
      sinon.stub(getStorage(), 'delete').rejects(new Error('sin permisos'));
      const consoleError = sinon.stub(console, 'error');

      expect((await request(app).delete(`/api/tasks/${taskId}`).set(auth())).status).to.equal(200);
      expect(consoleError.called).to.equal(true);
    });
  });
});
