// tests/unit/encrypted_storage.test.ts
import { expect } from 'chai';
import { randomBytes } from 'crypto';
import { EncryptedStorageDecorator } from '../../src/storage/encrypted_storage';
import { IStorageService, StorageIntegrityError, StorageNotFoundError } from '../../src/storage/storage_service';

class MemoryStorage implements IStorageService {
  public readonly files = new Map<string, Buffer>();
  public lastContentType = '';

  async upload(key: string, data: Buffer, contentType: string): Promise<void> {
    this.files.set(key, Buffer.from(data));
    this.lastContentType = contentType;
  }

  async read(key: string): Promise<Buffer> {
    const data = this.files.get(key);
    if (!data) throw new StorageNotFoundError(key);
    return Buffer.from(data);
  }

  async delete(key: string): Promise<void> {
    this.files.delete(key);
  }
}

const rejectsWith = async (action: () => Promise<unknown>): Promise<unknown> => {
  try {
    await action();
  } catch (error) {
    return error;
  }
  return undefined;
};

describe('Pruebas unitarias: cifrado de archivos (Decorator)', () => {
  let inner: MemoryStorage;
  let secret: Buffer;
  let storage: EncryptedStorageDecorator;

  beforeEach(() => {
    inner = new MemoryStorage();
    secret = randomBytes(32);
    storage = new EncryptedStorageDecorator(inner, secret);
  });

  it('debe devolver el contenido original al leer lo que se subió', async () => {
    const original = Buffer.from('Informe confidencial ñ 123', 'utf8');
    await storage.upload('tasks/t1/a.txt', original, 'text/plain');
    expect((await storage.read('tasks/t1/a.txt')).equals(original)).to.equal(true);
  });

  it('debe manejar archivos vacíos y binarios', async () => {
    const binary = randomBytes(2048);
    await storage.upload('a.bin', binary, 'application/octet-stream');
    await storage.upload('vacio.txt', Buffer.alloc(0), 'text/plain');

    expect((await storage.read('a.bin')).equals(binary)).to.equal(true);
    expect((await storage.read('vacio.txt')).length).to.equal(0);
  });

  it('debe guardar el contenido cifrado, sin texto en claro, y como binario genérico', async () => {
    await storage.upload('a.txt', Buffer.from('contenido secreto'), 'text/plain');
    const stored = inner.files.get('a.txt') as Buffer;

    expect(stored.toString('latin1')).to.not.include('contenido secreto');
    expect(stored.subarray(0, 4).toString()).to.equal('PMS1');
    expect(inner.lastContentType).to.equal('application/octet-stream');
  });

  it('debe usar un vector de inicialización distinto en cada subida', async () => {
    await storage.upload('uno.txt', Buffer.from('igual'), 'text/plain');
    await storage.upload('dos.txt', Buffer.from('igual'), 'text/plain');
    expect((inner.files.get('uno.txt') as Buffer).equals(inner.files.get('dos.txt') as Buffer)).to.equal(false);
  });

  it('debe detectar un archivo alterado', async () => {
    await storage.upload('a.txt', Buffer.from('contenido'), 'text/plain');
    const stored = inner.files.get('a.txt') as Buffer;
    stored[stored.length - 1] ^= 0xff;

    expect(await rejectsWith(() => storage.read('a.txt'))).to.be.instanceOf(StorageIntegrityError);
  });

  it('debe detectar una etiqueta de autenticación alterada', async () => {
    await storage.upload('a.txt', Buffer.from('contenido'), 'text/plain');
    const stored = inner.files.get('a.txt') as Buffer;
    stored[20] ^= 0xff;

    expect(await rejectsWith(() => storage.read('a.txt'))).to.be.instanceOf(StorageIntegrityError);
  });

  it('debe rechazar un archivo movido a otra clave', async () => {
    await storage.upload('tasks/t1/a.txt', Buffer.from('contenido'), 'text/plain');
    inner.files.set('tasks/t2/a.txt', inner.files.get('tasks/t1/a.txt') as Buffer);

    expect(await rejectsWith(() => storage.read('tasks/t2/a.txt'))).to.be.instanceOf(StorageIntegrityError);
  });

  it('debe rechazar la lectura con otra clave de cifrado', async () => {
    await storage.upload('a.txt', Buffer.from('contenido'), 'text/plain');
    const other = new EncryptedStorageDecorator(inner, randomBytes(32));

    expect(await rejectsWith(() => other.read('a.txt'))).to.be.instanceOf(StorageIntegrityError);
  });

  it('debe rechazar contenido sin la cabecera esperada o demasiado corto', async () => {
    inner.files.set('plano.txt', Buffer.from('texto sin cifrar, lo bastante largo para tener cabecera'));
    inner.files.set('corto.bin', Buffer.from('PMS1'));

    expect(await rejectsWith(() => storage.read('plano.txt'))).to.be.instanceOf(StorageIntegrityError);
    expect(await rejectsWith(() => storage.read('corto.bin'))).to.be.instanceOf(StorageIntegrityError);
  });

  it('debe propagar StorageNotFoundError cuando el archivo no existe', async () => {
    expect(await rejectsWith(() => storage.read('no-existe'))).to.be.instanceOf(StorageNotFoundError);
  });

  it('debe delegar el borrado al almacenamiento interno', async () => {
    await storage.upload('a.txt', Buffer.from('x'), 'text/plain');
    await storage.delete('a.txt');
    expect(inner.files.has('a.txt')).to.equal(false);
  });

  it('debe exigir una clave de 32 bytes', () => {
    expect(() => new EncryptedStorageDecorator(inner, randomBytes(16))).to.throw('32 bytes');
    expect(() => new EncryptedStorageDecorator(inner, randomBytes(64))).to.throw('32 bytes');
  });
});
