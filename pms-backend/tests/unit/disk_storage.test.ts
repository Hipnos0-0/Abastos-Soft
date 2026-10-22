// tests/unit/disk_storage.test.ts
import os from 'os';
import path from 'path';
import { promises as fs } from 'fs';
import { expect } from 'chai';
import { DiskStorageService } from '../../src/storage/disk_storage';
import { StorageNotFoundError } from '../../src/storage/storage_service';

describe('Pruebas unitarias: almacenamiento en disco', () => {
  let dir: string;
  let storage: DiskStorageService;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pms-disk-'));
    storage = new DiskStorageService(dir);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('debe guardar y leer un archivo creando las carpetas necesarias', async () => {
    await storage.upload('tasks/t1/archivo.pdf', Buffer.from('contenido'), 'application/pdf');
    expect((await storage.read('tasks/t1/archivo.pdf')).toString()).to.equal('contenido');
    expect((await fs.readdir(path.join(dir, 'tasks', 't1')))).to.deep.equal(['archivo.pdf']);
  });

  it('debe sobrescribir un archivo existente', async () => {
    await storage.upload('a.txt', Buffer.from('uno'), 'text/plain');
    await storage.upload('a.txt', Buffer.from('dos'), 'text/plain');
    expect((await storage.read('a.txt')).toString()).to.equal('dos');
  });

  it('debe lanzar StorageNotFoundError al leer un archivo que no existe', async () => {
    let error: unknown;
    try {
      await storage.read('no-existe.txt');
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(StorageNotFoundError);
  });

  it('debe eliminar un archivo y no fallar si ya no existe', async () => {
    await storage.upload('a.txt', Buffer.from('x'), 'text/plain');
    await storage.delete('a.txt');
    await storage.delete('a.txt');
    expect(await fs.readdir(dir)).to.deep.equal([]);
  });

  it('debe rechazar claves que salen de la carpeta de almacenamiento', async () => {
    for (const key of ['../fuera.txt', 'a/../../fuera.txt', path.resolve(dir, '..', 'fuera.txt')]) {
      let message = '';
      try {
        await storage.upload(key, Buffer.from('x'), 'text/plain');
      } catch (error: any) {
        message = error.message;
      }
      expect(message, `clave ${key}`).to.equal('Clave de archivo inválida');
    }
    expect(await fs.readdir(path.dirname(dir)).then((names) => names.includes('fuera.txt'))).to.equal(false);
  });

  it('debe rechazar la clave vacía o la propia carpeta raíz', async () => {
    for (const key of ['', '.']) {
      let message = '';
      try {
        await storage.read(key);
      } catch (error: any) {
        message = error.message;
      }
      expect(message, `clave "${key}"`).to.equal('Clave de archivo inválida');
    }
  });
});
