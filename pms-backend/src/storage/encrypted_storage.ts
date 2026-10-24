// src/storage/encrypted_storage.ts
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { IStorageService, StorageIntegrityError } from './storage_service';

const MAGIC = Buffer.from('PMS1');
const IV_LENGTH = 12;
const TAG_LENGTH = 16;
const HEADER_LENGTH = MAGIC.length + IV_LENGTH + TAG_LENGTH;

export class EncryptedStorageDecorator implements IStorageService {
  constructor(private readonly inner: IStorageService, private readonly secret: Buffer) {
    if (secret.length !== 32) {
      throw new Error('La clave de cifrado debe tener 32 bytes (64 caracteres hexadecimales o 44 en base64)');
    }
  }

  public async upload(key: string, data: Buffer, _contentType?: string): Promise<void> {
    const iv = randomBytes(IV_LENGTH);
    const cipher = createCipheriv('aes-256-gcm', this.secret, iv);
    cipher.setAAD(Buffer.from(key));
    const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
    const payload = Buffer.concat([MAGIC, iv, cipher.getAuthTag(), encrypted]);
    await this.inner.upload(key, payload, 'application/octet-stream');
  }

  public async read(key: string): Promise<Buffer> {
    const payload = await this.inner.read(key);
    if (payload.length < HEADER_LENGTH || !payload.subarray(0, MAGIC.length).equals(MAGIC)) {
      throw new StorageIntegrityError(key);
    }

    const iv = payload.subarray(MAGIC.length, MAGIC.length + IV_LENGTH);
    const tag = payload.subarray(MAGIC.length + IV_LENGTH, HEADER_LENGTH);
    const decipher = createDecipheriv('aes-256-gcm', this.secret, iv);
    decipher.setAAD(Buffer.from(key));
    decipher.setAuthTag(tag);

    try {
      return Buffer.concat([decipher.update(payload.subarray(HEADER_LENGTH)), decipher.final()]);
    } catch {
      throw new StorageIntegrityError(key);
    }
  }

  public delete(key: string): Promise<void> {
    return this.inner.delete(key);
  }
}
