// src/utils/pipeline.ts
export type Next = () => Promise<void>;
export type Middleware<Ctx> = (ctx: Ctx, next: Next) => Promise<void> | void;

export class Pipeline<Ctx> {
  private readonly middlewares: Middleware<Ctx>[] = [];

  public use(middleware: Middleware<Ctx>): this {
    this.middlewares.push(middleware);
    return this;
  }

  public async execute(ctx: Ctx): Promise<void> {
    let lastCalled = -1;

    const dispatch = async (index: number): Promise<void> => {
      if (index <= lastCalled) {
        throw new Error('next() llamado múltiples veces');
      }
      lastCalled = index;

      const middleware = this.middlewares[index];
      if (!middleware) return;
      await middleware(ctx, () => dispatch(index + 1));
    };

    await dispatch(0);
  }
}
