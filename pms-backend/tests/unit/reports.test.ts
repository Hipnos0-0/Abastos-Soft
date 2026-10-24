// tests/unit/reports.test.ts
import { expect } from 'chai';
import { CsvReportGenerator, escapeCsvCell } from '../../src/reports/csv_report';
import { JsonReportGenerator } from '../../src/reports/json_report';
import { SUPPORTED_FORMATS, getReportGenerator } from '../../src/reports/report_factory';
import { ProjectReport, ReportGenerator, ReportTask, computeSummary, slugify } from '../../src/reports/report_generator';
import { Priority, Status } from '../../src/components/tasks/tasks_entity';

const task = (overrides: Partial<ReportTask> = {}): ReportTask => ({
  id: 't', name: 'Tarea', status: Status.NotStarted, priority: Priority.Medium, assignee: null,
  estimatedStart: null, estimatedEnd: null, actualStart: null, actualEnd: null, overdue: false, ...overrides
});

const reportWith = (tasks: ReportTask[], name = 'Proyecto Demo'): ProjectReport => ({
  generatedAt: '2026-10-22T12:00:00.000Z',
  project: { id: 'p1', name, description: null, startTime: null, endTime: null, members: 2 },
  summary: computeSummary(tasks),
  tasks
});

const fakeDb: any = {};

class StubCsv extends CsvReportGenerator {
  constructor(private readonly fixture: ProjectReport) {
    super(fakeDb);
  }
  protected async fetchData(): Promise<ProjectReport> {
    return this.fixture;
  }
}

class StubJson extends JsonReportGenerator {
  constructor(private readonly fixture: ProjectReport) {
    super(fakeDb);
  }
  protected async fetchData(): Promise<ProjectReport> {
    return this.fixture;
  }
}

describe('Pruebas unitarias: reportes de proyecto (Template Method)', () => {
  describe('escapeCsvCell', () => {
    it('debe dejar intacto el texto simple y convertir null y undefined en vacío', () => {
      expect(escapeCsvCell('texto')).to.equal('texto');
      expect(escapeCsvCell(null)).to.equal('');
      expect(escapeCsvCell(undefined)).to.equal('');
      expect(escapeCsvCell(42)).to.equal('42');
    });

    it('debe entrecomillar las celdas con comas, comillas o saltos de línea y duplicar las comillas', () => {
      expect(escapeCsvCell('a,b')).to.equal('"a,b"');
      expect(escapeCsvCell('dijo "hola"')).to.equal('"dijo ""hola"""');
      expect(escapeCsvCell('línea 1\nlínea 2')).to.equal('"línea 1\nlínea 2"');
      expect(escapeCsvCell('línea 1\r\nlínea 2')).to.equal('"línea 1\r\nlínea 2"');
    });

    it('debe neutralizar las fórmulas de hoja de cálculo anteponiendo una comilla simple', () => {
      expect(escapeCsvCell('=SUM(A1:A9)')).to.equal("'=SUM(A1:A9)");
      expect(escapeCsvCell('+cmd|calc')).to.equal("'+cmd|calc");
      expect(escapeCsvCell('-2+3')).to.equal("'-2+3");
      expect(escapeCsvCell('@usuario')).to.equal("'@usuario");
      expect(escapeCsvCell('\tTabulada')).to.equal("'\tTabulada");
    });

    it('debe neutralizar y entrecomillar a la vez cuando hace falta', () => {
      expect(escapeCsvCell('=HYPERLINK("http://malo","clic")')).to.equal('"\'=HYPERLINK(""http://malo"",""clic"")"');
    });

    it('no debe alterar los números negativos, que no son texto', () => {
      expect(escapeCsvCell(-5)).to.equal('-5');
    });

    it('no debe tocar un texto que solo contiene el signo en medio', () => {
      expect(escapeCsvCell('a=b')).to.equal('a=b');
    });
  });

  describe('computeSummary', () => {
    it('debe devolver ceros cuando no hay tareas', () => {
      expect(computeSummary([])).to.deep.equal({
        totalTasks: 0, completed: 0, completionPercent: 0, overdue: 0, unassigned: 0,
        byStatus: { 'Not-Started': 0, 'In-Progress': 0, 'Completed': 0 },
        byPriority: { Low: 0, Medium: 0, High: 0 }
      });
    });

    it('debe contar por estado y prioridad, y calcular el avance redondeado', () => {
      const summary = computeSummary([
        task({ status: Status.Completed, priority: Priority.High, assignee: 'ana' }),
        task({ status: Status.Completed, priority: Priority.Low, assignee: 'luis' }),
        task({ status: Status.InProgress, priority: Priority.High, overdue: true }),
        task({ status: Status.NotStarted, overdue: true })
      ]);

      expect(summary.totalTasks).to.equal(4);
      expect(summary.completed).to.equal(2);
      expect(summary.completionPercent).to.equal(50);
      expect(summary.overdue).to.equal(2);
      expect(summary.unassigned).to.equal(2);
      expect(summary.byStatus).to.deep.equal({ 'Not-Started': 1, 'In-Progress': 1, 'Completed': 2 });
      expect(summary.byPriority).to.deep.equal({ Low: 1, Medium: 1, High: 2 });
    });

    it('debe redondear el porcentaje', () => {
      const tasks = [task({ status: Status.Completed }), task(), task()];
      expect(computeSummary(tasks).completionPercent).to.equal(33);
    });
  });

  describe('slugify', () => {
    it('debe convertir el nombre en un identificador seguro para nombres de archivo', () => {
      expect(slugify('Proyecto Ñandú: Fase 1 / Año')).to.equal('proyecto-nandu-fase-1-ano');
      expect(slugify('  --Hola  Mundo--  ')).to.equal('hola-mundo');
      expect(slugify('../../etc/passwd')).to.equal('etc-passwd');
    });

    it('debe usar un nombre por defecto y limitar la longitud', () => {
      expect(slugify('???')).to.equal('proyecto');
      expect(slugify('a'.repeat(100)).length).to.equal(40);
    });
  });

  describe('CsvReportGenerator', () => {
    const generate = async (tasks: ReportTask[], name?: string) => new StubCsv(reportWith(tasks, name)).generate('p1');

    it('debe generar un archivo UTF-8 con BOM, saltos CRLF y metadatos de descarga', async () => {
      const report = await generate([task()]);
      const text = report.body.toString('utf8');

      expect(report.body.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf]))).to.equal(true);
      expect(text.endsWith('\r\n')).to.equal(true);
      expect(text).to.not.match(/[^\r]\n/);
      expect(report.contentType).to.equal('text/csv; charset=utf-8');
      expect(report.attachment).to.equal(true);
      expect(report.filename).to.equal('reporte-proyecto-demo-20261022.csv');
    });

    it('debe incluir el resumen, una línea en blanco y la tabla de tareas', async () => {
      const lines = (await generate([task({ name: 'Diseñar', status: Status.Completed, assignee: 'ana', overdue: true })]))
        .body.toString('utf8').replace('﻿', '').split('\r\n');

      expect(lines.slice(0, 7)).to.deep.equal([
        'Proyecto,Proyecto Demo', 'Generado,2026-10-22T12:00:00.000Z', 'Total de tareas,1',
        'Completadas,1', 'Avance (%),100', 'Vencidas,1', 'Sin responsable,0'
      ]);
      expect(lines[7]).to.equal('');
      expect(lines[8]).to.equal('Tarea,Estado,Prioridad,Responsable,Inicio estimado,Fin estimado,Inicio real,Fin real,Vencida');
      expect(lines[9]).to.equal('Diseñar,Completed,Medium,ana,,,,,Sí');
    });

    it('debe escapar los nombres de tarea peligrosos o con caracteres especiales', async () => {
      const text = (await generate([
        task({ name: '=HYPERLINK("http://malo")' }),
        task({ name: 'Revisar, aprobar y "cerrar"' })
      ], '=Proyecto malo')).body.toString('utf8');

      expect(text).to.include("Proyecto,'=Proyecto malo");
      expect(text).to.include('"\'=HYPERLINK(""http://malo"")"');
      expect(text).to.include('"Revisar, aprobar y ""cerrar"""');
    });

    it('debe generar solo la cabecera cuando el proyecto no tiene tareas', async () => {
      const lines = (await generate([])).body.toString('utf8').split('\r\n');
      expect(lines).to.include('Total de tareas,0');
      expect(lines[lines.length - 2]).to.equal('Tarea,Estado,Prioridad,Responsable,Inicio estimado,Fin estimado,Inicio real,Fin real,Vencida');
    });
  });

  describe('JsonReportGenerator', () => {
    it('debe generar JSON válido, no como adjunto, con la misma estructura del reporte', async () => {
      const fixture = reportWith([task({ name: 'Una' })]);
      const report = await new StubJson(fixture).generate('p1');

      expect(JSON.parse(report.body.toString('utf8'))).to.deep.equal(fixture);
      expect(report.contentType).to.equal('application/json; charset=utf-8');
      expect(report.attachment).to.equal(false);
      expect(report.filename).to.equal('reporte-proyecto-demo-20261022.json');
    });
  });

  describe('algoritmo de la clase base', () => {
    class Recorder extends ReportGenerator<string> {
      public readonly steps: string[] = [];
      protected readonly contentType = 'text/plain';
      protected readonly extension = 'txt';

      constructor() {
        super(fakeDb, () => new Date('2026-10-22T00:00:00.000Z'), { log: (message: string) => this.steps.push(`audit:${message}`) });
      }
      protected async fetchData(projectId: string): Promise<ProjectReport> {
        this.steps.push(`fetch:${projectId}`);
        return reportWith([]);
      }
      protected formatData(): string {
        this.steps.push('format');
        return 'cuerpo';
      }
      protected async exportFile(formatted: string): Promise<Buffer> {
        this.steps.push(`export:${formatted}`);
        return Buffer.from(formatted);
      }
    }

    it('debe ejecutar los pasos siempre en el mismo orden', async () => {
      const recorder = new Recorder();
      await recorder.generate('p9');

      expect(recorder.steps).to.deep.equal(['fetch:p9', 'format', 'export:cuerpo', 'audit:[REPORTE] Proyecto p9: 6 bytes (txt)']);
    });

    it('no debe formatear ni exportar si falla la obtención de datos', async () => {
      const recorder = new Recorder();
      (recorder as any).fetchData = async () => { throw new Error('sin datos'); };

      let message = '';
      try {
        await recorder.generate('p9');
      } catch (error: any) {
        message = error.message;
      }
      expect(message).to.equal('sin datos');
      expect(recorder.steps).to.deep.equal([]);
    });
  });

  describe('fábrica de generadores (Strategy)', () => {
    it('debe ofrecer json y csv', () => {
      expect(SUPPORTED_FORMATS).to.have.members(['json', 'csv']);
      expect(getReportGenerator('csv')).to.be.instanceOf(CsvReportGenerator);
      expect(getReportGenerator('json')).to.be.instanceOf(JsonReportGenerator);
    });

    it('debe devolver null para formatos desconocidos, incluidos nombres de propiedades heredadas', () => {
      for (const format of ['pdf', '', 'toString', 'constructor', '__proto__', 'hasOwnProperty']) {
        expect(getReportGenerator(format), format).to.equal(null);
      }
    });
  });
});
