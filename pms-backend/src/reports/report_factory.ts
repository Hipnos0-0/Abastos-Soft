// src/reports/report_factory.ts
import { ReportGenerator } from './report_generator';
import { CsvReportGenerator } from './csv_report';
import { JsonReportGenerator } from './json_report';

const GENERATORS: Record<string, () => ReportGenerator<any>> = {
  json: () => new JsonReportGenerator(),
  csv: () => new CsvReportGenerator()
};

export const SUPPORTED_FORMATS = Object.keys(GENERATORS);

export const getReportGenerator = (format: string): ReportGenerator<any> | null =>
  Object.prototype.hasOwnProperty.call(GENERATORS, format) ? GENERATORS[format]() : null;
