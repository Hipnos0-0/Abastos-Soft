// src/reports/json_report.ts
import { ProjectReport, ReportGenerator } from './report_generator';

export class JsonReportGenerator extends ReportGenerator<string> {
  protected readonly contentType = 'application/json; charset=utf-8';
  protected readonly extension = 'json';
  protected readonly asAttachment = false;

  protected formatData(report: ProjectReport): string {
    return JSON.stringify(report, null, 2);
  }

  protected async exportFile(formatted: string): Promise<Buffer> {
    return Buffer.from(formatted, 'utf8');
  }
}
