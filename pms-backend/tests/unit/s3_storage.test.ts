// tests/unit/s3_storage.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { S3StorageService } from '../../src/storage/s3_storage';
import { StorageNotFoundError } from '../../src/storage/storage_service';

describe('Pruebas con stubs: almacenamiento S3', () => {
  let send: sinon.SinonStub;
  let storage: S3StorageService;

  beforeEach(() => {
    send = sinon.stub();
    storage = new S3StorageService('mi-bucket', 'us-east-2', { send });
  });

  it('debe subir el objeto con tipo de contenido y cifrado del lado del servidor', async () => {
    send.resolves({});
    await storage.upload('tasks/t1/a.pdf', Buffer.from('datos'), 'application/pdf');

    const command = send.firstCall.args[0];
    expect(command).to.be.instanceOf(PutObjectCommand);
    expect(command.input).to.deep.include({
      Bucket: 'mi-bucket',
      Key: 'tasks/t1/a.pdf',
      ContentType: 'application/pdf',
      ServerSideEncryption: 'AES256'
    });
    expect(Buffer.from(command.input.Body).toString()).to.equal('datos');
  });

  it('debe leer el objeto y devolver un Buffer', async () => {
    send.resolves({ Body: { transformToByteArray: async () => new Uint8Array([104, 111, 108, 97]) } });
    const data = await storage.read('tasks/t1/a.pdf');

    expect(send.firstCall.args[0]).to.be.instanceOf(GetObjectCommand);
    expect(send.firstCall.args[0].input).to.deep.equal({ Bucket: 'mi-bucket', Key: 'tasks/t1/a.pdf' });
    expect(Buffer.isBuffer(data)).to.equal(true);
    expect(data.toString()).to.equal('hola');
  });

  it('debe traducir NoSuchKey a StorageNotFoundError', async () => {
    send.rejects(Object.assign(new Error('no existe'), { name: 'NoSuchKey' }));
    let error: unknown;
    try {
      await storage.read('tasks/t1/a.pdf');
    } catch (caught) {
      error = caught;
    }
    expect(error).to.be.instanceOf(StorageNotFoundError);
  });

  it('debe propagar cualquier otro error de S3', async () => {
    send.rejects(Object.assign(new Error('acceso denegado'), { name: 'AccessDenied' }));
    let message = '';
    try {
      await storage.read('tasks/t1/a.pdf');
    } catch (error: any) {
      message = error.message;
    }
    expect(message).to.equal('acceso denegado');
  });

  it('debe eliminar el objeto', async () => {
    send.resolves({});
    await storage.delete('tasks/t1/a.pdf');

    expect(send.firstCall.args[0]).to.be.instanceOf(DeleteObjectCommand);
    expect(send.firstCall.args[0].input).to.deep.equal({ Bucket: 'mi-bucket', Key: 'tasks/t1/a.pdf' });
  });
});
