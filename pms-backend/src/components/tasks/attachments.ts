// src/components/tasks/attachments.ts
import path from 'path';
import { randomUUID } from 'crypto';
import { DatabaseUtil } from '../../utils/db';
import { isUuid } from '../../utils/validator';
import { IStorageService, StorageNotFoundError } from '../../storage/storage_service';
import { getStorage } from '../../storage/storage_factory';
import { Tasks } from './tasks_entity';

export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_FILES_PER_TASK = 10;

export interface AttachmentMeta {
  id: string;
  key: string;
  name: string;
  size: number;
  contentType: string;
  uploadedAt: string;
  uploadedBy: string;
}

export type PublicAttachment = Omit<AttachmentMeta, 'key'>;

export interface UploadedFile {
  originalname: string;
  buffer: Buffer;
  size: number;
}

export class AttachmentError extends Error {
  constructor(public readonly statusCode: number, message: string) {
    super(message);
    this.name = 'AttachmentError';
  }
}

const startsWith = (signature: number[]) => (buffer: Buffer) => signature.every((byte, index) => buffer[index] === byte);
const isText = (buffer: Buffer) => !buffer.includes(0) && Buffer.from(buffer.toString('utf8'), 'utf8').equals(buffer);
const isZip = startsWith([0x50, 0x4b, 0x03, 0x04]);

const ALLOWED_TYPES: Record<string, { contentType: string; matches: (buffer: Buffer) => boolean }> = {
  '.pdf': { contentType: 'application/pdf', matches: startsWith([0x25, 0x50, 0x44, 0x46, 0x2d]) },
  '.png': { contentType: 'image/png', matches: startsWith([0x89, 0x50, 0x4e, 0x47]) },
  '.jpg': { contentType: 'image/jpeg', matches: startsWith([0xff, 0xd8, 0xff]) },
  '.jpeg': { contentType: 'image/jpeg', matches: startsWith([0xff, 0xd8, 0xff]) },
  '.txt': { contentType: 'text/plain', matches: isText },
  '.csv': { contentType: 'text/csv', matches: isText },
  '.docx': { contentType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', matches: isZip },
  '.xlsx': { contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', matches: isZip }
};

export const ALLOWED_EXTENSIONS = Object.keys(ALLOWED_TYPES);

export const normalizeFileName = (originalName: string): string => {
  const decoded = Buffer.from(originalName, 'latin1').toString('utf8');
  const name = decoded.includes('�') ? originalName : decoded;
  const base = path.basename(name.replace(/\\/g, '/')).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120);
  return base && base !== '.' && base !== '..' ? base : 'archivo';
};

export const validateUpload = (file: UploadedFile): { name: string; extension: string; contentType: string } => {
  const name = normalizeFileName(file.originalname);
  const extension = path.extname(name).toLowerCase();
  const type = ALLOWED_TYPES[extension];

  if (!type) {
    throw new AttachmentError(415, `Tipo de archivo no permitido. Extensiones válidas: ${ALLOWED_EXTENSIONS.join(', ')}`);
  }
  if (file.buffer.length === 0) {
    throw new AttachmentError(400, 'El archivo está vacío');
  }
  if (file.buffer.length > MAX_FILE_BYTES) {
    throw new AttachmentError(413, `El archivo supera el máximo de ${MAX_FILE_BYTES / 1024 / 1024} MB`);
  }
  if (!type.matches(file.buffer)) {
    throw new AttachmentError(415, 'El contenido del archivo no corresponde a su extensión');
  }
  return { name, extension, contentType: type.contentType };
};

const isMeta = (value: any): value is AttachmentMeta =>
  value && isUuid(value.id) && typeof value.key === 'string' && typeof value.name === 'string'
  && typeof value.size === 'number' && typeof value.contentType === 'string'
  && typeof value.uploadedAt === 'string' && typeof value.uploadedBy === 'string';

export const parseAttachments = (raw: string | null | undefined): AttachmentMeta[] => {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isMeta) : [];
  } catch {
    return [];
  }
};

export const toPublic = ({ key, ...rest }: AttachmentMeta): PublicAttachment => rest;

export const collectTaskFiles = async (taskId: string): Promise<AttachmentMeta[]> => {
  const task = await new DatabaseUtil().getRepository(Tasks).findOne({
    where: { task_id: taskId },
    select: { task_id: true, supported_files: true }
  });
  return parseAttachments(task?.supported_files);
};

export const collectProjectFiles = async (projectId: string): Promise<AttachmentMeta[]> => {
  const tasks = await new DatabaseUtil().getRepository(Tasks).find({
    where: { project_id: projectId },
    select: { task_id: true, supported_files: true }
  });
  return tasks.flatMap((task) => parseAttachments(task.supported_files));
};

export const purgeAttachments = async (files: AttachmentMeta[]): Promise<void> => {
  if (files.length === 0) return;
  try {
    await new AttachmentService(getStorage()).purge(files);
  } catch (error: any) {
    console.error(`[ERROR] No se pudieron eliminar archivos adjuntos: ${error.message}`);
  }
};

export class AttachmentService {
  constructor(private readonly storage: IStorageService, private readonly db: DatabaseUtil = new DatabaseUtil()) {}

  public async list(taskId: string): Promise<PublicAttachment[]> {
    const task = await this.db.getRepository(Tasks).findOne({
      where: { task_id: taskId },
      select: { task_id: true, supported_files: true }
    });
    if (!task) throw new AttachmentError(404, 'Tarea no encontrada');
    return parseAttachments(task.supported_files).map(toPublic);
  }

  public async add(taskId: string, file: UploadedFile, uploadedBy: string): Promise<PublicAttachment> {
    const { name, extension, contentType } = validateUpload(file);
    const id = randomUUID();
    const key = `tasks/${taskId}/${id}${extension}`;

    await this.storage.upload(key, file.buffer, contentType);
    try {
      return await this.mutate(taskId, (current) => {
        if (current.length >= MAX_FILES_PER_TASK) {
          throw new AttachmentError(409, `La tarea ya tiene el máximo de ${MAX_FILES_PER_TASK} archivos`);
        }
        const meta: AttachmentMeta = {
          id, key, name, size: file.buffer.length, contentType, uploadedAt: new Date().toISOString(), uploadedBy
        };
        return { next: [...current, meta], result: toPublic(meta) };
      });
    } catch (error) {
      await this.storage.delete(key).catch(() => undefined);
      throw error;
    }
  }

  public async read(taskId: string, fileId: string): Promise<{ meta: PublicAttachment; data: Buffer }> {
    const task = await this.db.getRepository(Tasks).findOne({
      where: { task_id: taskId },
      select: { task_id: true, supported_files: true }
    });
    if (!task) throw new AttachmentError(404, 'Tarea no encontrada');

    const meta = parseAttachments(task.supported_files).find((item) => item.id === fileId);
    if (!meta) throw new AttachmentError(404, 'Archivo no encontrado');

    try {
      return { meta: toPublic(meta), data: await this.storage.read(meta.key) };
    } catch (error: any) {
      if (error instanceof StorageNotFoundError) throw new AttachmentError(404, 'El archivo ya no está disponible');
      throw error;
    }
  }

  public async remove(taskId: string, fileId: string): Promise<void> {
    const removed = await this.mutate(taskId, (current) => {
      const meta = current.find((item) => item.id === fileId);
      if (!meta) throw new AttachmentError(404, 'Archivo no encontrado');
      return { next: current.filter((item) => item.id !== fileId), result: meta };
    });
    await this.purge([removed]);
  }

  public async purge(files: AttachmentMeta[]): Promise<void> {
    const results = await Promise.allSettled(files.map((file) => this.storage.delete(file.key)));
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        console.error(`[ERROR] No se pudo borrar el archivo ${files[index].key}: ${result.reason?.message ?? result.reason}`);
      }
    });
  }

  private mutate<R>(
    taskId: string,
    change: (current: AttachmentMeta[]) => { next: AttachmentMeta[]; result: R } | Promise<{ next: AttachmentMeta[]; result: R }>
  ): Promise<R> {
    return this.db.getDataSource().transaction(async (manager) => {
      const task = await manager.findOne(Tasks, { where: { task_id: taskId }, lock: { mode: 'pessimistic_write' } });
      if (!task) throw new AttachmentError(404, 'Tarea no encontrada');

      const { next, result } = await change(parseAttachments(task.supported_files));
      await manager.update(Tasks, { task_id: taskId }, { supported_files: JSON.stringify(next) });
      return result;
    });
  }
}
