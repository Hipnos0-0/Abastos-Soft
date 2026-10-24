// src/storage/storage_service.ts
export interface IStorageService {
  upload(key: string, data: Buffer, contentType: string): Promise<void>;
  read(key: string): Promise<Buffer>;
  delete(key: string): Promise<void>;
}

export class StorageNotFoundError extends Error {
  constructor(key: string) {
    super(`Archivo no encontrado: ${key}`);
    this.name = 'StorageNotFoundError';
  }
}

export class StorageIntegrityError extends Error {
  constructor(key: string) {
    super(`El archivo ${key} está dañado o fue alterado`);
    this.name = 'StorageIntegrityError';
  }
}
