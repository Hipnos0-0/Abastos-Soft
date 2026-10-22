// tests/unit/pipeline.test.ts
import { expect } from 'chai';
import { Pipeline } from '../../src/utils/pipeline';

interface Ctx {
  log: string[];
  value?: number;
}

describe('Pruebas unitarias: pipeline de middlewares', () => {
  it('debe ejecutar los middlewares en orden de cebolla: entrada, núcleo y salida', async () => {
    const pipeline = new Pipeline<Ctx>()
      .use(async (ctx, next) => { ctx.log.push('a:antes'); await next(); ctx.log.push('a:después'); })
      .use(async (ctx, next) => { ctx.log.push('b:antes'); await next(); ctx.log.push('b:después'); })
      .use((ctx) => { ctx.log.push('núcleo'); });

    const ctx: Ctx = { log: [] };
    await pipeline.execute(ctx);

    expect(ctx.log).to.deep.equal(['a:antes', 'b:antes', 'núcleo', 'b:después', 'a:después']);
  });

  it('debe permitir encadenar use() y mezclar middlewares síncronos y asíncronos', async () => {
    const pipeline = new Pipeline<Ctx>();
    expect(pipeline.use((ctx, next) => next())).to.equal(pipeline);

    pipeline.use(async (ctx, next) => { ctx.value = 1; await next(); }).use((ctx) => { ctx.value = (ctx.value ?? 0) + 1; });
    const ctx: Ctx = { log: [] };
    await pipeline.execute(ctx);
    expect(ctx.value).to.equal(2);
  });

  it('no debe ejecutar el resto de la cadena cuando un middleware no llama a next', async () => {
    const pipeline = new Pipeline<Ctx>()
      .use((ctx) => { ctx.log.push('corta'); })
      .use((ctx) => { ctx.log.push('nunca'); });

    const ctx: Ctx = { log: [] };
    await pipeline.execute(ctx);
    expect(ctx.log).to.deep.equal(['corta']);
  });

  it('debe terminar sin error cuando la cadena está vacía o el último llama a next', async () => {
    await new Pipeline<Ctx>().execute({ log: [] });
    await new Pipeline<Ctx>().use((ctx, next) => next()).execute({ log: [] });
  });

  it('debe fallar si un middleware llama a next más de una vez', async () => {
    const pipeline = new Pipeline<Ctx>().use(async (ctx, next) => { await next(); await next(); }).use(() => undefined);

    let message = '';
    try {
      await pipeline.execute({ log: [] });
    } catch (error: any) {
      message = error.message;
    }
    expect(message).to.equal('next() llamado múltiples veces');
  });

  it('debe propagar los errores y permitir que un middleware exterior los atrape', async () => {
    const pipeline = new Pipeline<Ctx>()
      .use(async (ctx, next) => {
        try {
          await next();
        } catch (error: any) {
          ctx.log.push(`atrapado: ${error.message}`);
        }
      })
      .use(() => { throw new Error('falla interna'); });

    const ctx: Ctx = { log: [] };
    await pipeline.execute(ctx);
    expect(ctx.log).to.deep.equal(['atrapado: falla interna']);
  });

  it('debe rechazar la ejecución cuando nadie atrapa el error', async () => {
    const pipeline = new Pipeline<Ctx>().use(async () => { throw new Error('sin manejar'); });

    let message = '';
    try {
      await pipeline.execute({ log: [] });
    } catch (error: any) {
      message = error.message;
    }
    expect(message).to.equal('sin manejar');
  });

  it('debe poder ejecutarse varias veces con contextos independientes', async () => {
    const pipeline = new Pipeline<Ctx>().use((ctx) => { ctx.value = (ctx.value ?? 0) + 1; });
    const first: Ctx = { log: [] };
    const second: Ctx = { log: [], value: 10 };
    await Promise.all([pipeline.execute(first), pipeline.execute(second)]);

    expect([first.value, second.value]).to.deep.equal([1, 11]);
  });
});
