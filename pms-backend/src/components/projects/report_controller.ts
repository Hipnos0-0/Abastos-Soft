// src/components/projects/report_controller.ts
import { NextFunction, Request, Response } from 'express';
import { ReportError } from '../../reports/report_generator';
import { SUPPORTED_FORMATS, getReportGenerator } from '../../reports/report_factory';

export class ReportController {
  public generate = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const format = String(req.query.format ?? 'json').toLowerCase();
    const generator = getReportGenerator(format);
    if (!generator) {
      res.status(400).json({ statusCode: 400, status: 'error', message: `Formato no soportado. Use: ${SUPPORTED_FORMATS.join(', ')}` });
      return;
    }

    try {
      const report = await generator.generate(String(req.params.id));
      res.setHeader('Content-Type', report.contentType);
      res.setHeader('Content-Length', String(report.body.length));
      if (report.attachment) {
        res.setHeader('Content-Disposition', `attachment; filename="${report.filename}"`);
      }
      res.status(200).end(report.body);
    } catch (error) {
      if (error instanceof ReportError) {
        res.status(error.statusCode).json({ statusCode: error.statusCode, status: 'error', message: error.message });
        return;
      }
      next(error);
    }
  };
}
