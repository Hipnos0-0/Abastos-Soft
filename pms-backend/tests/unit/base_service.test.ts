// tests/unit/base_service.test.ts
import { expect } from 'chai';
import sinon from 'sinon';
import { BaseService } from '../../src/utils/base_service';

const buildRepo = (overrides: Record<string, unknown> = {}) => ({
  create: sinon.stub().callsFake((data: object) => data),
  save: sinon.stub().callsFake(async (entity: object) => ({ id: '1', ...entity })),
  find: sinon.stub().resolves([{ id: '1' }]),
  findAndCount: sinon.stub().resolves([[{ id: '1' }], 45]),
  findOne: sinon.stub().resolves({ id: '1', name: 'viejo' }),
  merge: sinon.stub().callsFake((target: object, source: object) => Object.assign(target, source)),
  delete: sinon.stub().resolves({ affected: 1 }),
  ...overrides
});

const build = (repo: ReturnType<typeof buildRepo>) => new BaseService<any>(repo as any, 'id');

describe('Pruebas con stubs: servicio base (BaseService)', () => {
  describe('create', () => {
    it('debe devolver 201 con la entidad guardada', async () => {
      const result = await build(buildRepo()).create({ name: 'nuevo' });
      expect(result).to.deep.equal({ statusCode: 201, status: 'success', data: { id: '1', name: 'nuevo' } });
    });

    it('debe traducir la violación de unicidad de PostgreSQL a 409 con el detalle', async () => {
      const repo = buildRepo({ save: sinon.stub().rejects({ code: '23505', detail: 'Key (name)=(x) already exists.' }) });
      const result = await build(repo).create({ name: 'x' });
      expect(result).to.deep.equal({ statusCode: 409, status: 'error', message: 'Key (name)=(x) already exists.' });
    });

    it('debe usar un mensaje por defecto cuando el 409 no trae detalle', async () => {
      const repo = buildRepo({ save: sinon.stub().rejects({ code: '23505' }) });
      expect((await build(repo).create({})).message).to.equal('El registro ya existe');
    });

    it('debe devolver 500 con el mensaje de cualquier otro error', async () => {
      const repo = buildRepo({ save: sinon.stub().rejects(new Error('conexión perdida')) });
      expect(await build(repo).create({})).to.deep.equal({ statusCode: 500, status: 'error', message: 'conexión perdida' });
    });
  });

  describe('findAll', () => {
    it('debe devolver 200 con los registros', async () => {
      expect(await build(buildRepo()).findAll({ name: 'x' })).to.deep.equal({ statusCode: 200, status: 'success', data: [{ id: '1' }] });
    });

    it('debe devolver 500 si falla la consulta', async () => {
      const repo = buildRepo({ find: sinon.stub().rejects(new Error('boom')) });
      expect((await build(repo).findAll()).statusCode).to.equal(500);
    });
  });

  describe('findPaginated', () => {
    it('debe calcular el desplazamiento, el orden y el total de páginas', async () => {
      const repo = buildRepo();
      const result = await build(repo).findPaginated({ status: 'activo' }, 3, 20);

      expect(repo.findAndCount.firstCall.args[0]).to.deep.equal({
        where: { status: 'activo' },
        order: { created_at: 'DESC' },
        skip: 40,
        take: 20
      });
      expect(result.meta).to.deep.equal({ page: 3, limit: 20, total: 45, totalPages: 3 });
    });

    it('debe devolver 0 páginas cuando no hay registros', async () => {
      const repo = buildRepo({ findAndCount: sinon.stub().resolves([[], 0]) });
      expect((await build(repo).findPaginated({}, 1, 20)).meta?.totalPages).to.equal(0);
    });

    it('debe devolver 500 si falla la consulta', async () => {
      const repo = buildRepo({ findAndCount: sinon.stub().rejects(new Error('boom')) });
      expect((await build(repo).findPaginated({}, 1, 20)).statusCode).to.equal(500);
    });
  });

  describe('findOne', () => {
    it('debe devolver 200 cuando existe y buscar por el campo clave configurado', async () => {
      const repo = buildRepo();
      const result = await build(repo).findOne('abc');
      expect(result.statusCode).to.equal(200);
      expect(repo.findOne.firstCall.args[0]).to.deep.equal({ where: { id: 'abc' } });
    });

    it('debe devolver 404 cuando no existe', async () => {
      const repo = buildRepo({ findOne: sinon.stub().resolves(null) });
      expect((await build(repo).findOne('abc')).statusCode).to.equal(404);
    });

    it('debe devolver 500 si falla la consulta', async () => {
      const repo = buildRepo({ findOne: sinon.stub().rejects(new Error('boom')) });
      expect((await build(repo).findOne('abc')).statusCode).to.equal(500);
    });
  });

  describe('update', () => {
    it('debe mezclar los datos nuevos con el registro existente', async () => {
      const result = await build(buildRepo()).update('1', { name: 'nuevo' });
      expect(result.statusCode).to.equal(200);
      expect(result.data).to.deep.equal({ id: '1', name: 'nuevo' });
    });

    it('debe devolver 404 cuando el registro no existe', async () => {
      const repo = buildRepo({ findOne: sinon.stub().resolves(null) });
      expect((await build(repo).update('1', {})).statusCode).to.equal(404);
      expect(repo.save.called).to.equal(false);
    });

    it('debe devolver 500 si falla el guardado', async () => {
      const repo = buildRepo({ save: sinon.stub().rejects(new Error('boom')) });
      expect((await build(repo).update('1', {})).statusCode).to.equal(500);
    });
  });

  describe('delete', () => {
    it('debe devolver 200 cuando se elimina', async () => {
      expect((await build(buildRepo()).delete('1')).statusCode).to.equal(200);
    });

    it('debe devolver 404 cuando no se eliminó ninguna fila', async () => {
      const repo = buildRepo({ delete: sinon.stub().resolves({ affected: 0 }) });
      expect((await build(repo).delete('1')).statusCode).to.equal(404);
    });

    it('debe devolver 500 si falla el borrado', async () => {
      const repo = buildRepo({ delete: sinon.stub().rejects(new Error('boom')) });
      expect((await build(repo).delete('1')).statusCode).to.equal(500);
    });
  });
});
