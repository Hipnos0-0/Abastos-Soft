// tests/integration/reports.test.ts
import request from 'supertest';
import { expect } from 'chai';
import sinon from 'sinon';
import { app, adminToken, createRoleAndUser } from '../helpers/api';
import { NotificationUtil } from '../../src/utils/notification_util';
import { REPORT_PAGE_SIZE } from '../../src/reports/report_generator';

describe('Pruebas de integración: reporte de proyecto', () => {
  let token: string;
  let reader: { roleId: string; userId: string; email: string; token: string };
  let blind: { roleId: string; userId: string; email: string; token: string };
  let projectId: string;
  let emptyProjectId: string;

  const auth = (value = token) => ({ Authorization: `Bearer ${value}` });
  const report = (id: string, query = '', as = token) =>
    request(app).get(`/api/projects/${id}/report${query}`).set(auth(as)).buffer(true).parse((res, done) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(chunk));
      res.on('end', () => done(null, Buffer.concat(chunks)));
    });
  const text = (res: request.Response): string => (res.body as Buffer).toString('utf8');
  const json = (res: request.Response): any => JSON.parse(text(res));
  const createTask = async (body: object) => request(app).post('/api/tasks').set(auth()).send({ project_id: projectId, ...body });

  before(async () => {
    sinon.stub(NotificationUtil, 'enqueueEmails').resolves();
    token = await adminToken();
    reader = await createRoleAndUser(token, 'lectorrep', 'get_details_project');
    blind = await createRoleAndUser(token, 'ciegorep', 'get_details_task');

    projectId = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Ñandú: Reporte', user_ids: [reader.userId] })).body.data.project_id;
    emptyProjectId = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Vacío' })).body.data.project_id;

    const past = '2020-01-01T00:00:00.000Z';
    const done = (await createTask({ name: '=Tarea completada', priority: 'High', user_id: reader.userId, estimated_end_time: past })).body.data.task_id;
    await request(app).put(`/api/tasks/${done}`).set(auth()).send({ name: '=Tarea completada', project_id: projectId, status: 'In-Progress' });
    await request(app).put(`/api/tasks/${done}`).set(auth()).send({ name: '=Tarea completada', project_id: projectId, status: 'Completed' });
    await createTask({ name: 'Vencida, "sin responsable"', estimated_end_time: past });
    await createTask({ name: 'Pendiente normal', priority: 'Low' });
  });

  after(async () => {
    sinon.restore();
    await request(app).delete(`/api/projects/${projectId}`).set(auth());
    await request(app).delete(`/api/projects/${emptyProjectId}`).set(auth());
    for (const user of [reader, blind]) {
      await request(app).delete(`/api/users/${user.userId}`).set(auth());
      await request(app).delete(`/api/roles/${user.roleId}`).set(auth());
    }
  });

  describe('formato JSON', () => {
    it('debe ser el formato por defecto y no descargarse como adjunto', async () => {
      const res = await report(projectId);
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.equal('application/json; charset=utf-8');
      expect(res.headers['content-disposition']).to.equal(undefined);
      expect(json(res)).to.have.keys(['generatedAt', 'project', 'summary', 'tasks']);
    });

    it('debe incluir proyecto, resumen y tareas calculados', async () => {
      const data = json(await report(projectId, '?format=json'));

      expect(data.project).to.include({ id: projectId, name: 'Proyecto Ñandú: Reporte', members: 2 });
      expect(data.summary).to.deep.include({ totalTasks: 3, completed: 1, completionPercent: 33, overdue: 1, unassigned: 2 });
      expect(data.summary.byStatus).to.deep.equal({ 'Not-Started': 2, 'In-Progress': 0, 'Completed': 1 });
      expect(data.summary.byPriority).to.deep.equal({ Low: 1, Medium: 1, High: 1 });
      expect(data.tasks).to.have.lengthOf(3);
    });

    it('debe mostrar el nombre del responsable, las fechas reales y la marca de vencida', async () => {
      const tasks = json(await report(projectId)).tasks;
      const completed = tasks.find((task: any) => task.name === '=Tarea completada');
      const overdue = tasks.find((task: any) => task.name.startsWith('Vencida'));

      expect(completed).to.include({ assignee: 'lectorrep', status: 'Completed', overdue: false });
      expect(completed.actualStart).to.be.a('string');
      expect(completed.actualEnd).to.be.a('string');
      expect(overdue).to.include({ assignee: null, overdue: true, actualStart: null });
    });

    it('debe aceptar el formato sin distinguir mayúsculas', async () => {
      expect((await report(projectId, '?format=JSON')).status).to.equal(200);
    });

    it('debe devolver ceros y lista vacía para un proyecto sin tareas', async () => {
      const data = json(await report(emptyProjectId));
      expect(data.tasks).to.deep.equal([]);
      expect(data.summary).to.deep.include({ totalTasks: 0, completionPercent: 0, overdue: 0, unassigned: 0 });
    });
  });

  describe('formato CSV', () => {
    it('debe descargarse como adjunto con nombre seguro', async () => {
      const res = await report(projectId, '?format=csv');
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.equal('text/csv; charset=utf-8');
      expect(res.headers['content-disposition']).to.match(/^attachment; filename="reporte-proyecto-nandu-reporte-\d{8}\.csv"$/);
    });

    it('debe incluir BOM, saltos CRLF y una fila por tarea', async () => {
      const res = await report(projectId, '?format=csv');
      const body = res.body as Buffer;
      const lines = text(res).replace('﻿', '').split('\r\n');

      expect(body.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).to.equal(true);
      expect(lines[2]).to.equal('Total de tareas,3');
      expect(lines.filter((line) => line !== '').length).to.equal(7 + 1 + 3);
    });

    it('debe neutralizar fórmulas y escapar comas y comillas en los nombres de tareas', async () => {
      const csv = text(await report(projectId, '?format=csv'));
      expect(csv).to.include("'=Tarea completada");
      expect(csv).to.include('"Vencida, ""sin responsable"""');
    });

    it('debe generar solo el encabezado en un proyecto vacío', async () => {
      const lines = text(await report(emptyProjectId, '?format=csv')).split('\r\n');
      expect(lines).to.include('Total de tareas,0');
      expect(lines[lines.length - 2]).to.match(/^Tarea,Estado,/);
    });
  });

  describe('errores y permisos', () => {
    it('debe responder 400 a formatos no soportados, incluidos nombres heredados de objetos', async () => {
      for (const format of ['pdf', 'xml', 'toString', '__proto__', 'constructor']) {
        const res = await request(app).get(`/api/projects/${projectId}/report?format=${format}`).set(auth());
        expect(res.status, format).to.equal(400);
        expect(res.body.message).to.equal('Formato no soportado. Use: json, csv');
      }
    });

    it('debe responder 404 para proyectos inexistentes', async () => {
      const res = await request(app).get('/api/projects/99999999-9999-4999-8999-999999999999/report').set(auth());
      expect(res.status).to.equal(404);
      expect(res.body.message).to.equal('Proyecto no encontrado');
    });

    it('debe responder 404 para ids que no son UUID, sin error de base de datos', async () => {
      const res = await request(app).get('/api/projects/abc/report').set(auth());
      expect(res.status).to.equal(404);
    });

    it('debe exigir autenticación', async () => {
      expect((await request(app).get(`/api/projects/${projectId}/report`)).status).to.equal(401);
    });

    it('debe exigir el permiso get_details_project', async () => {
      expect((await report(projectId, '', blind.token)).status).to.equal(403);
      expect((await report(projectId, '', reader.token)).status).to.equal(200);
    });
  });

  describe('volumen', () => {
    it('debe recorrer todas las páginas internas cuando hay más tareas que el tamaño de página', async function () {
      this.timeout(60000);
      const total = REPORT_PAGE_SIZE + 5;
      const bulk = (await request(app).post('/api/projects').set(auth()).send({ name: 'Proyecto Volumen' })).body.data.project_id;
      try {
        for (let start = 0; start < total; start += 25) {
          await Promise.all(Array.from({ length: Math.min(25, total - start) }, (_, offset) =>
            request(app).post('/api/tasks').set(auth()).send({ name: `Masiva ${start + offset}`, project_id: bulk })));
        }
        const data = json(await report(bulk));
        expect(data.summary.totalTasks).to.equal(total);
        expect(new Set(data.tasks.map((task: any) => task.id)).size).to.equal(total);
      } finally {
        await request(app).delete(`/api/projects/${bulk}`).set(auth());
      }
    });
  });
});
