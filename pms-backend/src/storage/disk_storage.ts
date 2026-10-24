// src/storage/disk_storage.ts
import { promises as fs } from 'fs';
import path from 'path';
import { IStorageService, StorageNotFoundError } from './storage_service';

export class DiskStorageService implements IStorageService {
  private readonly root: string;

  constructor(uploadDir: string) {
    this.root = path.resolve(uploadDir);
  }

  private resolve(key: string): string {
    const target = path.resolve(this.root, key);
    if (!target.startsWith(this.root + path.sep)) {
      throw new Error('Clave de archivo inválida');
    }
    return target;
  }

  public async upload(key: string, data: Buffer, _contentType?: string): Promise<void> {
    const target = this.resolve(key);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data, { mode: 0o600 });
  }

  public async read(key: string): Promise<Buffer> {
    try {
      return await fs.readFile(this.resolve(key));
    } catch (error: any) {
      if (error.code === 'ENOENT') throw new StorageNotFoundError(key);
      throw error;
    }
  }

  public async delete(key: string): Promise<void> {
    await fs.rm(this.resolve(key), { force: true });
  }
}
