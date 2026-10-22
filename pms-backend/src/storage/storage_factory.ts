// src/storage/storage_factory.ts
import path from 'path';
import { IStorageService } from './storage_service';
import { DiskStorageService } from './disk_storage';
import { EncryptedStorageDecorator } from './encrypted_storage';
import { createLoggingProxy } from './logging_proxy';

export type StorageType = 'local' | 's3';

export const parseEncryptionKey = (value: string): Buffer =>
  /^[0-9a-f]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');

export class StorageFactory {
  public static createStorage(type: StorageType = (process.env.STORAGE_PROVIDER as StorageType) || 'local'): IStorageService {
    switch (type) {
      case 'local': {
        return new DiskStorageService(process.env.LOCAL_UPLOAD_DIR || path.join(process.cwd(), 'uploads'));
      }
      case 's3': {
        const bucket = process.env.AWS_S3_BUCKET;
        if (!bucket) {
          throw new Error('Error de configuración: AWS_S3_BUCKET no está definido');
        }
        const { S3StorageService } = require('./s3_storage') as typeof import('./s3_storage');
        return new S3StorageService(bucket, process.env.AWS_REGION || 'us-east-1');
      }
      default:
        throw new Error(`Tipo de almacenamiento no soportado: ${type}`);
    }
  }

  public static createConfiguredStorage(): IStorageService {
    let storage = StorageFactory.createStorage();

    const encryptionKey = process.env.STORAGE_ENCRYPTION_KEY;
    if (encryptionKey) {
      storage = new EncryptedStorageDecorator(storage, parseEncryptionKey(encryptionKey));
    }

    if (process.env.STORAGE_LOG !== 'false') {
      storage = createLoggingProxy(storage, 'Storage');
    }
    return storage;
  }
}

let instance: IStorageService | null = null;

export const getStorage = (): IStorageService => {
  if (!instance) instance = StorageFactory.createConfiguredStorage();
  return instance;
};

export const resetStorage = (): void => {
  instance = null;
};
