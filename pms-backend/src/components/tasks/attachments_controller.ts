// src/components/tasks/attachments_controller.ts
import { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import { isUuid } from '../../utils/validator';
import { TaskNotifications } from '../../utils/task_notifications';
import { ActivityLog } from '../../utils/activity_log';
import { getStorage } from '../../storage/storage_factory';
import { TasksService } from './tasks_service';
import { Tasks } from './tasks_entity';
import { AttachmentError, AttachmentService, MAX_FILE_BYTES } from './attachments';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, parts: 7 }
}).single('file');

const sendError = (res: Response, statusCode: number, message: string) =>
  res.status(statusCode).json({ statusCode, status: 'error', message });

export const uploadSingle = (req: Request, res: Response, next: NextFunction) => {
  upload(req, res, (error: unknown) => {
    if (!error) return next();
    if (error instanceof multer.MulterError) {
      return error.code === 'LIMIT_FILE_SIZE'
        ? sendError(res, 413, `El archivo supera el máximo de ${MAX_FILE_BYTES / 1024 / 1024} MB`)
        : sendError(res, 400, 'Solicitud de archivo inválida');
    }
    return next(error);
  });
};

const asciiName = (name: string): string => name.replace(/[^A-Za-z0-9._-]/g, '_');

export class AttachmentController {
  private service = (): AttachmentService => new AttachmentService(getStorage());

  private fail(res: Response, next: NextFunction, error: unknown) {
    if (error instanceof AttachmentError) return sendError(res, error.statusCode, error.message);
    return next(error);
  }

  public upload = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      if (!req.file) {
        sendError(res, 400, 'Debe enviar un archivo en el campo "file"');
        return;
      }

      const taskId = String(req.params.id);
      const task = await new TasksService().findOne(taskId);
      if (task.statusCode !== 200) {
        sendError(res, 404, 'Tarea no encontrada');
        return;
      }

      const actorId = req.user?.user_id as string;
      const attachment = await this.service().add(taskId, req.file, actorId);
      await TaskNotifications.attachmentAdded(task.data as Tasks, attachment.name, actorId);
      await ActivityLog.record(taskId, actorId, 'attachment.added', { name: attachment.name });
      res.status(201).json({ statusCode: 201, status: 'success', data: attachment });
    } catch (error) {
      this.fail(res, next, error);
    }
  };

  public list = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const data = await this.service().list(String(req.params.id));
      res.status(200).json({ statusCode: 200, status: 'success', data });
    } catch (error) {
      this.fail(res, next, error);
    }
  };

  public download = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const fileId = String(req.params.fileId);
      if (!isUuid(fileId)) {
        sendError(res, 404, 'Archivo no encontrado');
        return;
      }

      const { meta, data } = await this.service().read(String(req.params.id), fileId);
      res.setHeader('Content-Type', meta.contentType);
      res.setHeader('Content-Length', String(data.length));
      res.setHeader('Content-Disposition', `attachment; filename="${asciiName(meta.name)}"; filename*=UTF-8''${encodeURIComponent(meta.name)}`);
      res.status(200).end(data);
    } catch (error) {
      this.fail(res, next, error);
    }
  };

  public remove = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const fileId = String(req.params.fileId);
      if (!isUuid(fileId)) {
        sendError(res, 404, 'Archivo no encontrado');
        return;
      }

      await this.service().remove(String(req.params.id), fileId);
      await ActivityLog.record(String(req.params.id), req.user?.user_id as string, 'attachment.removed', { fileId });
      res.status(200).json({ statusCode: 200, status: 'success', message: 'Archivo eliminado' });
    } catch (error) {
      this.fail(res, next, error);
    }
  };
}
