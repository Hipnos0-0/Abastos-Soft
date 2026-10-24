// src/utils/async_iterators.ts
export interface Batch<T> {
  items: T[];
  nextPage: number | null;
}

export async function* fetchInBatches<T>(
  fetcher: (page: number) => Promise<Batch<T>>,
  maxPages = 10000
): AsyncGenerator<T[], void, unknown> {
  let page: number | null = 1;

  for (let fetched = 0; page !== null; fetched++) {
    if (fetched >= maxPages) {
      throw new Error(`Se superó el máximo de ${maxPages} páginas`);
    }

    const response: Batch<T> = await fetcher(page);
    if (response.items.length > 0) yield response.items;

    if (response.nextPage !== null && response.nextPage <= page) {
      throw new Error('La siguiente página debe ser mayor que la actual');
    }
    page = response.nextPage;
  }
}

export const collectAll = async <T>(batches: AsyncIterable<T[]>): Promise<T[]> => {
  const all: T[] = [];
  for await (const batch of batches) all.push(...batch);
  return all;
};
