// tests/unit/logging_proxy.test.ts
import { expect } from 'chai';
import { createLoggingProxy } from '../../src/storage/logging_proxy';

class Calculator {
  public readonly constant = 7;

  add(a: number, b: number): number {
    return a + b;
  }

  async addLater(a: number, b: number): Promise<number> {
    return a + b;
  }

  explode(): never {
    throw new Error('falla síncrona');
  }

  async explodeLater(): Promise<never> {
    throw new Error('falla asíncrona');
  }

  upload(key: string, data: Buffer, options: object): string {
    return `${key}:${data.length}:${typeof options}`;
  }
}

const recordingLogger = () => {
  const lines: { level: 'log' | 'error'; message: string }[] = [];
  return {
    lines,
    log: (message: string) => lines.push({ level: 'log', message }),
    error: (message: string) => lines.push({ level: 'error', message })
  };
};

describe('Pruebas unitarias: registro de actividad (Proxy)', () => {
  it('debe conservar los métodos síncronos como síncronos', () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);
    const result = proxy.add(2, 3);

    expect(result).to.equal(5);
    expect(result).to.not.be.instanceOf(Promise);
  });

  it('debe conservar los métodos asíncronos y su valor', async () => {
    const proxy = createLoggingProxy(new Calculator(), 'Calc', recordingLogger());
    expect(await proxy.addLater(2, 3)).to.equal(5);
  });

  it('debe registrar el nombre del método y la duración', async () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);
    proxy.add(1, 2);
    await proxy.addLater(1, 2);

    expect(logger.lines[0].message).to.match(/^\[AUDITORÍA\] Calc\.add\(number, number\) completó en \d+\.\d{2} ms$/);
    expect(logger.lines[1].message).to.match(/^\[AUDITORÍA\] Calc\.addLater\(number, number\) completó en \d+\.\d{2} ms$/);
  });

  it('debe resumir los argumentos sin volcar su contenido', () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);
    proxy.upload('tasks/t1/a.pdf', Buffer.from('contenido muy privado'), { password: 'secreta' });

    const message = logger.lines[0].message;
    expect(message).to.include('Calc.upload(tasks/t1/a.pdf, Buffer(21), object)');
    expect(message).to.not.include('privado').and.not.include('secreta');
  });

  it('debe truncar los textos largos', () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);
    proxy.upload('x'.repeat(200), Buffer.alloc(1), {});

    expect(logger.lines[0].message).to.include('x'.repeat(77) + '...');
    expect(logger.lines[0].message).to.not.include('x'.repeat(78));
  });

  it('debe registrar y relanzar los errores síncronos', () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);

    expect(() => proxy.explode()).to.throw('falla síncrona');
    expect(logger.lines[0].level).to.equal('error');
    expect(logger.lines[0].message).to.match(/Calc\.explode\(\) falló en .* ms: falla síncrona/);
  });

  it('debe registrar y relanzar los errores asíncronos', async () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);
    let message = '';
    try {
      await proxy.explodeLater();
    } catch (error: any) {
      message = error.message;
    }

    expect(message).to.equal('falla asíncrona');
    expect(logger.lines[0].level).to.equal('error');
  });

  it('no debe envolver propiedades que no son métodos ni el constructor', () => {
    const logger = recordingLogger();
    const proxy = createLoggingProxy(new Calculator(), 'Calc', logger);

    expect(proxy.constant).to.equal(7);
    expect(proxy.constructor).to.equal(Calculator);
    expect(proxy instanceof Calculator).to.equal(true);
    expect(logger.lines).to.have.lengthOf(0);
  });

  it('no debe comportarse como una promesa al devolverlo desde una función asíncrona', async () => {
    const proxy = createLoggingProxy(new Calculator(), 'Calc', recordingLogger());
    const resolved = await (async () => proxy)();
    expect(resolved).to.equal(proxy);
  });

  it('debe usar el método sobre el objeto original, preservando this', () => {
    class Counter {
      private total = 0;
      increment(): number {
        return ++this.total;
      }
    }
    const proxy = createLoggingProxy(new Counter(), 'Counter', recordingLogger());
    proxy.increment();
    expect(proxy.increment()).to.equal(2);
  });
});
