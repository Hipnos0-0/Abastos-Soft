// tests/unit/storage_factory.test.ts
import os from 'os';
import path from 'path';
import { promises as fs } from 'fs';
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import { StorageFactory, getStorage, parseEncryptionKey, resetStorage } from '../../src/storage/storage_factory';
import { DiskStorageService } from '../../src/storage/disk_storage';
import { S3StorageService } from '../../src/storage/s3_storage';

const KEYS = ['STORAGE_PROVIDER', 'LOCAL_UPLOAD_DIR', 'AWS_S3_BUCKET', 'AWS_REGION', 'STORAGE_ENCRYPTION_KEY', 'STORAGE_LOG'];

describe('Pruebas unitarias: fábrica de almacenamiento (Factory y Singleton)', () => {
  const saved: Record<string, string | undefined> = {};
  let dir: string;

  beforeEach(async () => {
    for (const key of KEYS) saved[key] = process.env[key];
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pms-factory-'));
    process.env.LOCAL_UPLOAD_DIR = dir;
    process.env.STORAGE_PROVIDER = 'local';
    delete process.env.STORAGE_ENCRYPTION_KEY;
    process.env.STORAGE_LOG = 'false';
    resetStorage();
  });

  afterEach(async () => {
    for (const key of KEYS) {
      if (saved[key] === undefined) delete process.env[key];
      else process.env[key] = saved[key];
    }
    resetStorage();
    await fs.rm(dir, { recursive: true, force: true });
  });

  describe('createStorage', () => {
    it('debe crear almacenamiento en disco por defecto', () => {
      delete process.env.STORAGE_PROVIDER;
      expect(StorageFactory.createStorage()).to.be.instanceOf(DiskStorageService);
    });

    it('debe crear almacenamiento en disco cuando el tipo es local', () => {
      expect(StorageFactory.createStorage('local')).to.be.instanceOf(DiskStorageService);
    });

    it('debe crear almacenamiento S3 cuando hay bucket configurado', () => {
      process.env.AWS_S3_BUCKET = 'bucket-de-prueba';
      expect(StorageFactory.createStorage('s3')).to.be.instanceOf(S3StorageService);
    });

    it('debe fallar con S3 si falta el nombre del bucket', () => {
      delete process.env.AWS_S3_BUCKET;
      expect(() => StorageFactory.createStorage('s3')).to.throw('AWS_S3_BUCKET no está definido');
    });

    it('debe fallar con un tipo de almacenamiento desconocido', () => {
      expect(() => StorageFactory.createStorage('ftp' as any)).to.throw('Tipo de almacenamiento no soportado: ftp');
    });

    it('debe leer el tipo desde STORAGE_PROVIDER', () => {
      process.env.STORAGE_PROVIDER = 'ftp';
      expect(() => StorageFactory.createStorage()).to.throw('no soportado');
    });
  });

  describe('createConfiguredStorage', () => {
    it('no debe cifrar cuando no hay clave configurada', async () => {
      const storage = StorageFactory.createConfiguredStorage();
      await storage.upload('a/archivo.txt', Buffer.from('texto en claro'), 'text/plain');

      expect((await fs.readFile(path.join(dir, 'a', 'archivo.txt'))).toString()).to.equal('texto en claro');
    });

    it('debe cifrar el contenido en reposo cuando hay clave', async () => {
      process.env.STORAGE_ENCRYPTION_KEY = randomBytes(32).toString('base64');
      const storage = StorageFactory.createConfiguredStorage();
      await storage.upload('a/archivo.txt', Buffer.from('texto secreto'), 'text/plain');

      const onDisk = await fs.readFile(path.join(dir, 'a', 'archivo.txt'));
      expect(onDisk.toString('latin1')).to.not.include('texto secreto');
      expect((await storage.read('a/archivo.txt')).toString()).to.equal('texto secreto');
    });

    it('debe rechazar una clave de cifrado con longitud incorrecta', () => {
      process.env.STORAGE_ENCRYPTION_KEY = Buffer.alloc(16).toString('base64');
      expect(() => StorageFactory.createConfiguredStorage()).to.throw('32 bytes');
    });

    it('debe registrar la actividad cuando STORAGE_LOG no está desactivado', async () => {
      delete process.env.STORAGE_LOG;
      const messages: string[] = [];
      const original = console.log;
      console.log = (message: string) => { messages.push(String(message)); };
      try {
        await StorageFactory.createConfiguredStorage().upload('a/b.txt', Buffer.from('x'), 'text/plain');
      } finally {
        console.log = original;
      }
      expect(messages.join('\n')).to.match(/\[AUDITORÍA\] Storage\.upload\(a\/b\.txt, Buffer\(1\), text\/plain\) completó en/);
    });
  });

  describe('parseEncryptionKey', () => {
    it('debe aceptar la clave en hexadecimal y en base64', () => {
      const raw = randomBytes(32);
      expect(parseEncryptionKey(raw.toString('hex')).equals(raw)).to.equal(true);
      expect(parseEncryptionKey(raw.toString('base64')).equals(raw)).to.equal(true);
    });
  });

  describe('getStorage (singleton)', () => {
    it('debe devolver siempre la misma instancia', () => {
      expect(getStorage()).to.equal(getStorage());
    });

    it('debe crear una instancia nueva después de resetStorage', () => {
      const first = getStorage();
      resetStorage();
      expect(getStorage()).to.not.equal(first);
    });
  });
});
