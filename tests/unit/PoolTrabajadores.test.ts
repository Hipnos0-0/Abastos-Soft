import { PoolTrabajadores } from '../../src/infrastructure/workers/PoolTrabajadores';

/** Hilo de prueba: responde según el "modo" que reciba la tarea. */
const CODIGO = `
const { parentPort, threadId } = require('node:worker_threads');
parentPort.on('message', ({ tarea }) => {
  const inicio = Date.now();
  if (tarea.modo === 'doble') {
    parentPort.postMessage({ ok: true, resultado: tarea.valor * 2, hilo: threadId, ms: 0 });
  } else if (tarea.modo === 'ocupado') {
    while (Date.now() - inicio < tarea.ms) { /* CPU a tope */ }
    parentPort.postMessage({ ok: true, resultado: threadId, hilo: threadId, ms: Date.now() - inicio });
  } else if (tarea.modo === 'falla') {
    parentPort.postMessage({ ok: false, error: 'falló a propósito', hilo: threadId, ms: 0 });
  } else if (tarea.modo === 'cae') {
    throw new Error('el hilo se cayó');
  }
  /* modo "colgado": nunca responde */
});
`;

function nuevoPool(tamano = 2, timeoutMs = 5000): PoolTrabajadores {
  return new PoolTrabajadores({ archivo: CODIGO, eval: true, tamano, timeoutMs });
}

describe('PoolTrabajadores (Worker Threads)', () => {
  let pool: PoolTrabajadores;
  afterEach(async () => {
    await pool.cerrar();
  });

  it('ejecuta tareas en un hilo distinto al principal', async () => {
    pool = nuevoPool();
    const r = await pool.ejecutar<number>({ modo: 'doble', valor: 21 });
    expect(r.resultado).toBe(42);
    expect(r.hilo).toBeGreaterThan(0); // el hilo principal es el 0
  });

  it('reutiliza hilos y no supera el tamaño del pool', async () => {
    pool = nuevoPool(2);
    const resultados = await Promise.all(
      Array.from({ length: 10 }, (_, i) => pool.ejecutar<number>({ modo: 'doble', valor: i })),
    );
    expect(resultados.map((r) => r.resultado)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
    expect(pool.estado().creados).toBeLessThanOrEqual(2);
    expect(pool.estado().completadas).toBe(10);
  });

  it('procesa en paralelo: dos tareas largas no tardan el doble', async () => {
    pool = nuevoPool(2);
    await pool.ejecutar({ modo: 'doble', valor: 1 }); // calienta
    await pool.ejecutar({ modo: 'doble', valor: 1 });
    const inicio = Date.now();
    const [a, b] = await Promise.all([
      pool.ejecutar<number>({ modo: 'ocupado', ms: 400 }),
      pool.ejecutar<number>({ modo: 'ocupado', ms: 400 }),
    ]);
    expect(Date.now() - inicio).toBeLessThan(750);
    expect(a.hilo).not.toBe(b.hilo);
  });

  it('no bloquea el event loop del hilo principal mientras trabaja', async () => {
    pool = nuevoPool(1);
    await pool.ejecutar({ modo: 'doble', valor: 1 }); // el hilo ya está creado
    let ticks = 0;
    const reloj = setInterval(() => (ticks += 1), 10);
    await pool.ejecutar({ modo: 'ocupado', ms: 300 });
    clearInterval(reloj);
    // Si el cálculo hubiera corrido aquí, el intervalo no habría podido ejecutarse
    expect(ticks).toBeGreaterThan(10);
  });

  it('rechaza la tarea cuando el hilo reporta un error y sigue funcionando', async () => {
    pool = nuevoPool(1);
    await expect(pool.ejecutar({ modo: 'falla' })).rejects.toThrow('falló a propósito');
    expect((await pool.ejecutar<number>({ modo: 'doble', valor: 4 })).resultado).toBe(8);
    expect(pool.estado().fallidas).toBe(1);
  });

  it('reemplaza un hilo que se cae', async () => {
    pool = nuevoPool(1);
    await expect(pool.ejecutar({ modo: 'cae' })).rejects.toThrow('el hilo se cayó');
    expect((await pool.ejecutar<number>({ modo: 'doble', valor: 5 })).resultado).toBe(10);
  });

  it('corta con 504 las tareas que exceden el tiempo máximo y se recupera', async () => {
    pool = nuevoPool(1, 300);
    await expect(pool.ejecutar({ modo: 'colgado' })).rejects.toMatchObject({ status: 504 });
    expect((await pool.ejecutar<number>({ modo: 'doble', valor: 6 })).resultado).toBe(12);
  });

  it('al cerrar rechaza lo pendiente y no acepta más tareas', async () => {
    pool = nuevoPool(1, 10_000);
    // Los manejadores se registran antes de cerrar para que el rechazo no quede sin atender
    const verificaciones = Promise.all([
      expect(pool.ejecutar({ modo: 'colgado' })).rejects.toMatchObject({ status: 503 }),
      expect(pool.ejecutar({ modo: 'doble', valor: 1 })).rejects.toMatchObject({ status: 503 }),
    ]);
    await pool.cerrar();
    await verificaciones;
    await expect(pool.ejecutar({ modo: 'doble', valor: 1 })).rejects.toMatchObject({ status: 503 });
  });
});
