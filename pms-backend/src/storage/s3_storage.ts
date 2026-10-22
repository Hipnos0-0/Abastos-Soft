// src/storage/s3_storage.ts
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { IStorageService, StorageNotFoundError } from './storage_service';

export interface S3Sender {
  send(command: any): Promise<any>;
}

export class S3StorageService implements IStorageService {
  constructor(
    private readonly bucket: string,
    region: string,
    private readonly client: S3Sender = new S3Client({ region })
  ) {}

  public async upload(key: string, data: Buffer, contentType: string): Promise<void> {
    await this.client.send(new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      Body: data,
      ContentType: contentType,
      ServerSideEncryption: 'AES256'
    }));
  }

  public async read(key: string): Promise<Buffer> {
    try {
      const response = await this.client.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await response.Body.transformToByteArray());
    } catch (error: any) {
      if (error.name === 'NoSuchKey') throw new StorageNotFoundError(key);
      throw error;
    }
  }

  public async delete(key: string): Promise<void> {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key: key }));
  }
}
