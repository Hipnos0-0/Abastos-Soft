// tests/unit/async_iterators.test.ts
import { expect } from 'chai';
import { Batch, collectAll, fetchInBatches } from '../../src/utils/async_iterators';

const paged = (pages: number[][]) => {
  const calls: number[] = [];
  const fetcher = async (page: number): Promise<Batch<number>> => {
    calls.push(page);
    return { items: pages[page - 1] ?? [], nextPage: page < pages.length ? page + 1 : null };
  };
  return { calls, fetcher };
};

const rejection = async (action: () => Promise<unknown>): Promise<string> => {
  try {
    await action();
  } catch (error: any) {
    return error.message;
  }
  return '';
};

describe('Pruebas unitarias: iteración asíncrona por lotes', () => {
  it('debe entregar los lotes en orden hasta que nextPage sea null', async () => {
    const { fetcher, calls } = paged([[1, 2], [3, 4], [5]]);
    const batches: number[][] = [];
    for await (const batch of fetchInBatches(fetcher)) batches.push(batch);

    expect(batches).to.deep.equal([[1, 2], [3, 4], [5]]);
    expect(calls).to.deep.equal([1, 2, 3]);
  });

  it('no debe entregar lotes vacíos', async () => {
    const { fetcher } = paged([[1], [], [2]]);
    const batches: number[][] = [];
    for await (const batch of fetchInBatches(fetcher)) batches.push(batch);

    expect(batches).to.deep.equal([[1], [2]]);
  });

  it('no debe entregar nada cuando la primera página está vacía', async () => {
    const { fetcher, calls } = paged([[]]);
    expect(await collectAll(fetchInBatches(fetcher))).to.deep.equal([]);
    expect(calls).to.deep.equal([1]);
  });

  it('debe pedir las páginas bajo demanda y detenerse cuando el consumidor sale del bucle', async () => {
    const { fetcher, calls } = paged([[1], [2], [3]]);
    for await (const batch of fetchInBatches(fetcher)) {
      if (batch[0] === 2) break;
    }
    expect(calls).to.deep.equal([1, 2]);
  });

  it('debe fallar si la siguiente página no avanza, en lugar de iterar para siempre', async () => {
    const fetcher = async (): Promise<Batch<number>> => ({ items: [1], nextPage: 1 });
    expect(await rejection(() => collectAll(fetchInBatches(fetcher)))).to.equal('La siguiente página debe ser mayor que la actual');
  });

  it('debe fallar al superar el máximo de páginas', async () => {
    const fetcher = async (page: number): Promise<Batch<number>> => ({ items: [page], nextPage: page + 1 });
    expect(await rejection(() => collectAll(fetchInBatches(fetcher, 3)))).to.equal('Se superó el máximo de 3 páginas');
  });

  it('debe propagar los errores del origen de datos', async () => {
    const fetcher = async (): Promise<Batch<number>> => { throw new Error('base de datos caída'); };
    expect(await rejection(() => collectAll(fetchInBatches(fetcher)))).to.equal('base de datos caída');
  });

  it('collectAll debe aplanar todos los lotes en una lista', async () => {
    const { fetcher } = paged([[1, 2], [3], [4, 5, 6]]);
    expect(await collectAll(fetchInBatches(fetcher))).to.deep.equal([1, 2, 3, 4, 5, 6]);
  });
});
