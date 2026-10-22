// tests/integration/indexes.test.ts
import { expect } from 'chai';
import { DatabaseUtil } from '../../src/utils/db';

describe('Pruebas de integración: índices B-Tree de PostgreSQL', () => {
  const query = (sql: string, params: unknown[] = []): Promise<any[]> => new DatabaseUtil().getDataSource().query(sql, params);

  const indexesOf = async (table: string): Promise<string[]> =>
    (await query('SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = $1', [table])).map((row) => row.indexdef as string);

  const expectIndex = async (table: string, columns: string) => {
    const defs = await indexesOf(table);
    const match = defs.find((def) => def.includes('USING btree') && def.includes(`(${columns})`));
    expect(match, `${table} (${columns})\n${defs.join('\n')}`).to.be.a('string');
  };

  it('debe indexar las tareas por proyecto y fecha, y por responsable', async () => {
    await expectIndex('tasks', 'project_id, created_at');
    await expectIndex('tasks', 'user_id');
  });

  it('debe indexar los comentarios por tarea y fecha', async () => {
    await expectIndex('comments', 'task_id, created_at');
  });

  it('debe indexar el historial de cambios por tarea y fecha', async () => {
    await expectIndex('task_history', 'task_id, created_at');
  });

  it('debe conservar los índices únicos de nombre (tareas, proyectos, roles)', async () => {
    for (const table of ['tasks', 'projects', 'roles']) {
      const defs = await indexesOf(table);
      expect(defs.some((def) => def.includes('UNIQUE') && def.includes('(name)')), table).to.equal(true);
    }
  });

  it('debe poder usar el índice del historial para filtrar y ordenar por tarea', async () => {
    const runner = new DatabaseUtil().getDataSource().createQueryRunner();
    try {
      await runner.startTransaction();
      await runner.query('SET LOCAL enable_seqscan = off');
      const rows = await runner.query(`EXPLAIN SELECT * FROM task_history WHERE task_id = '99999999-9999-4999-8999-999999999999' ORDER BY created_at DESC`);
      const text = rows.map((row: any) => row['QUERY PLAN']).join('\n');
      expect(text).to.match(/Index (Only )?Scan/);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  });
});
