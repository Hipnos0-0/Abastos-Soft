// src/demos/event_loop_demo.ts
import { readFile } from 'node:fs';

export const runEventLoopDemo = (log: (message: string) => void = console.log): Promise<void> =>
  new Promise<void>((resolve) => {
    let pending = 3;
    const done = () => {
      if (--pending === 0) resolve();
    };

    log('1. Inicio síncrono');

    setTimeout(() => {
      log('4. Macrotarea: setTimeout (fase Timers)');
      done();
    }, 0);

    setImmediate(() => {
      log('5. Macrotarea: setImmediate (fase Check)');
      done();
    });

    Promise.resolve().then(() => log('3. Microtarea: Promise.then'));

    process.nextTick(() => log('2. Microtarea prioritaria: process.nextTick'));

    log('6. Fin síncrono');

    readFile(__filename, () => {
      setTimeout(() => {
        log('8. Dentro de una E/S: setTimeout');
        done();
      }, 0);
      setImmediate(() => log('7. Dentro de una E/S: setImmediate siempre va antes'));
    });
  });

if (require.main === module) {
  runEventLoopDemo().then(() => {
    console.log('Nota: entre 4 y 5 el orden no está garantizado desde el módulo principal; 7 antes de 8 sí lo está.');
  });
}
