// tests/unit/attachments.test.ts
import { expect } from 'chai';
import {
  AttachmentError,
  AttachmentMeta,
  MAX_FILE_BYTES,
  normalizeFileName,
  parseAttachments,
  toPublic,
  validateUpload
} from '../../src/components/tasks/attachments';

const file = (originalname: string, content: Buffer | string) => {
  const buffer = Buffer.isBuffer(content) ? content : Buffer.from(content);
  return { originalname, buffer, size: buffer.length };
};

const PDF = '%PDF-1.4\ncontenido';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('datos')]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from('datos')]);
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('datos')]);

const statusOf = (action: () => unknown): number | undefined => {
  try {
    action();
  } catch (error) {
    return error instanceof AttachmentError ? error.statusCode : -1;
  }
  return undefined;
};

describe('Pruebas unitarias: validación de archivos adjuntos', () => {
  describe('normalizeFileName', () => {
    it('debe conservar un nombre normal', () => {
      expect(normalizeFileName('Informe final.pdf')).to.equal('Informe final.pdf');
    });

    it('debe quitar cualquier ruta, de Linux o de Windows', () => {
      expect(normalizeFileName('../../etc/passwd.txt')).to.equal('passwd.txt');
      expect(normalizeFileName('C:\\fakepath\\informe.pdf')).to.equal('informe.pdf');
      expect(normalizeFileName('a/b\\c/d.png')).to.equal('d.png');
    });

    it('debe eliminar caracteres de control', () => {
      expect(normalizeFileName('in\u0000for\nme\u007f.pdf')).to.equal('informe.pdf');
    });

    it('debe recuperar un nombre UTF-8 que llegó interpretado como latin1', () => {
      const mojibake = Buffer.from('Informe ñandú.pdf', 'utf8').toString('latin1');
      expect(normalizeFileName(mojibake)).to.equal('Informe ñandú.pdf');
    });

    it('no debe alterar un nombre que ya está bien codificado', () => {
      expect(normalizeFileName('Informe ñandú.pdf')).to.equal('Informe ñandú.pdf');
    });

    it('debe limitar la longitud a 120 caracteres', () => {
      expect(normalizeFileName('a'.repeat(300) + '.pdf').length).to.equal(120);
    });

    it('debe usar un nombre por defecto cuando queda vacío', () => {
      expect(normalizeFileName('   ')).to.equal('archivo');
      expect(normalizeFileName('../')).to.equal('archivo');
    });
  });

  describe('validateUpload', () => {
    it('debe aceptar cada tipo permitido con su contenido real', () => {
      const cases: [string, Buffer | string, string][] = [
        ['a.pdf', PDF, 'application/pdf'],
        ['a.png', PNG, 'image/png'],
        ['a.jpg', JPG, 'image/jpeg'],
        ['a.jpeg', JPG, 'image/jpeg'],
        ['a.txt', 'texto con acentos áéí', 'text/plain'],
        ['a.csv', 'a,b\n1,2', 'text/csv'],
        ['a.docx', ZIP, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
        ['a.xlsx', ZIP, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
      ];
      for (const [name, content, contentType] of cases) {
        expect(validateUpload(file(name, content)).contentType, name).to.equal(contentType);
      }
    });

    it('debe ignorar mayúsculas en la extensión y devolverla en minúsculas', () => {
      expect(validateUpload(file('INFORME.PDF', PDF))).to.deep.equal({ name: 'INFORME.PDF', extension: '.pdf', contentType: 'application/pdf' });
    });

    it('debe rechazar extensiones no permitidas con 415', () => {
      for (const name of ['virus.exe', 'script.js', 'pagina.html', 'imagen.svg', 'archivo.php', 'sin_extension', '.pdf.exe']) {
        expect(statusOf(() => validateUpload(file(name, PDF))), name).to.equal(415);
      }
    });

    it('debe rechazar un archivo vacío con 400', () => {
      expect(statusOf(() => validateUpload(file('a.txt', Buffer.alloc(0))))).to.equal(400);
    });

    it('debe rechazar un archivo mayor al límite con 413 y aceptar uno justo en el límite', () => {
      expect(statusOf(() => validateUpload(file('a.txt', Buffer.alloc(MAX_FILE_BYTES + 1, 0x61))))).to.equal(413);
      expect(statusOf(() => validateUpload(file('a.txt', Buffer.alloc(MAX_FILE_BYTES, 0x61))))).to.equal(undefined);
    });

    it('debe rechazar un contenido que no corresponde a la extensión con 415', () => {
      expect(statusOf(() => validateUpload(file('falso.pdf', 'esto es texto')))).to.equal(415);
      expect(statusOf(() => validateUpload(file('falso.png', PDF)))).to.equal(415);
      expect(statusOf(() => validateUpload(file('falso.jpg', PNG)))).to.equal(415);
      expect(statusOf(() => validateUpload(file('falso.docx', PDF)))).to.equal(415);
      expect(statusOf(() => validateUpload(file('falso.xlsx', JPG)))).to.equal(415);
    });

    it('debe rechazar texto con bytes nulos o con UTF-8 inválido', () => {
      expect(statusOf(() => validateUpload(file('a.txt', Buffer.from([0x68, 0x00, 0x6f]))))).to.equal(415);
      expect(statusOf(() => validateUpload(file('a.csv', Buffer.from([0xc3, 0x28]))))).to.equal(415);
    });

    it('debe usar el nombre ya limpio para decidir la extensión', () => {
      expect(validateUpload(file('../../x.pdf', PDF)).name).to.equal('x.pdf');
    });
  });

  describe('parseAttachments y toPublic', () => {
    const meta: AttachmentMeta = {
      id: '11111111-1111-4111-8111-111111111111',
      key: 'tasks/t/11111111-1111-4111-8111-111111111111.pdf',
      name: 'a.pdf',
      size: 10,
      contentType: 'application/pdf',
      uploadedAt: '2026-10-22T00:00:00.000Z',
      uploadedBy: 'u1'
    };

    it('debe devolver una lista vacía para valores vacíos o inválidos', () => {
      for (const raw of [null, undefined, '', 'no es json', '{"a":1}', '"texto"', '42']) {
        expect(parseAttachments(raw as any), String(raw)).to.deep.equal([]);
      }
    });

    it('debe leer una lista guardada', () => {
      expect(parseAttachments(JSON.stringify([meta]))).to.deep.equal([meta]);
    });

    it('debe descartar elementos que no tienen la forma esperada', () => {
      const broken = [meta, { ...meta, id: 'no-uuid' }, { ...meta, size: '10' }, { ...meta, key: undefined }, null, 5];
      expect(parseAttachments(JSON.stringify(broken))).to.deep.equal([meta]);
    });

    it('debe quitar la clave interna de almacenamiento al presentar', () => {
      expect(toPublic(meta)).to.not.have.property('key');
      expect(toPublic(meta)).to.include({ id: meta.id, name: 'a.pdf', size: 10 });
    });
  });
});
