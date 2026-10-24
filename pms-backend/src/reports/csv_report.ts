// src/reports/csv_report.ts
import { ProjectReport, ReportGenerator } from './report_generator';

export const escapeCsvCell = (value: unknown): string => {
  let text = value === null || value === undefined ? '' : String(value);
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export class CsvReportGenerator extends ReportGenerator<string[][]> {
  protected readonly contentType = 'text/csv; charset=utf-8';
  protected readonly extension = 'csv';

  protected formatData(report: ProjectReport): string[][] {
    const { project, summary } = report;
    return [
      ['Proyecto', project.name],
      ['Generado', report.generatedAt],
      ['Total de tareas', String(summary.totalTasks)],
      ['Completadas', String(summary.completed)],
      ['Avance (%)', String(summary.completionPercent)],
      ['Vencidas', String(summary.overdue)],
      ['Sin responsable', String(summary.unassigned)],
      [],
      ['Tarea', 'Estado', 'Prioridad', 'Responsable', 'Inicio estimado', 'Fin estimado', 'Inicio real', 'Fin real', 'Vencida'],
      ...report.tasks.map((task) => [
        task.name,
        task.status,
        task.priority,
        task.assignee ?? '',
        task.estimatedStart ?? '',
        task.estimatedEnd ?? '',
        task.actualStart ?? '',
        task.actualEnd ?? '',
        task.overdue ? 'Sí' : 'No'
      ])
    ];
  }

  protected async exportFile(rows: string[][]): Promise<Buffer> {
    const content = rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
    return Buffer.from(`﻿${content}\r\n`, 'utf8');
  }
}
