// tests/unit/common.test.ts
import { expect } from 'chai';
import { bcryptCompare, encryptString, parsePagination, pick, Rights } from '../../src/utils/common';

describe('Pruebas unitarias: utilidades comunes', () => {
  describe('encryptString y bcryptCompare', () => {
    it('debe generar un hash distinto del texto plano y verificarlo correctamente', async () => {
      const hash = await encryptString('Admin123!');
      expect(hash).to.be.a('string').and.not.equal('Admin123!');
      expect(await bcryptCompare('Admin123!', hash)).to.equal(true);
    });

    it('debe rechazar una contraseña incorrecta', async () => {
      const hash = await encryptString('Admin123!');
      expect(await bcryptCompare('Otra123!', hash)).to.equal(false);
    });

    it('debe generar hashes distintos para la misma contraseña (sal aleatoria)', async () => {
      const [first, second] = await Promise.all([encryptString('Admin123!'), encryptString('Admin123!')]);
      expect(first).to.not.equal(second);
    });
  });

  describe('parsePagination', () => {
    it('debe usar página 1 y límite 20 por defecto', () => {
      expect(parsePagination({})).to.deep.equal({ page: 1, limit: 20 });
    });

    it('debe respetar valores válidos', () => {
      expect(parsePagination({ page: '3', limit: '50' })).to.deep.equal({ page: 3, limit: 50 });
    });

    it('debe limitar el tamaño máximo a 100', () => {
      expect(parsePagination({ limit: '5000' }).limit).to.equal(100);
    });

    it('debe corregir valores inválidos, negativos o no numéricos', () => {
      expect(parsePagination({ page: '-4', limit: '0' })).to.deep.equal({ page: 1, limit: 20 });
      expect(parsePagination({ page: 'abc', limit: 'xyz' })).to.deep.equal({ page: 1, limit: 20 });
    });
  });

  describe('pick', () => {
    it('debe copiar solo las claves permitidas que existen', () => {
      const result = pick({ name: 'a', role: 'admin', extra: 1 }, ['name', 'missing']);
      expect(result).to.deep.equal({ name: 'a' });
    });

    it('debe conservar valores null y descartar los undefined', () => {
      const result = pick({ a: null, b: undefined }, ['a', 'b']);
      expect(result).to.deep.equal({ a: null });
    });

    it('no debe permitir que el cliente envíe claves primarias no listadas', () => {
      const result = pick({ name: 'x', project_id: 'forzado' }, ['name']);
      expect(result).to.not.have.property('project_id');
    });
  });

  describe('Rights', () => {
    it('cada módulo debe tener un ALL consistente con sus permisos individuales', () => {
      for (const [moduleName, rights] of Object.entries(Rights)) {
        const { ALL, ...individual } = rights as Record<string, string>;
        const fromAll = ALL.split(',').sort();
        const fromIndividual = Object.values(individual).sort();
        expect(fromIndividual, `módulo ${moduleName}`).to.deep.equal(fromAll);
      }
    });
  });
});
