import { randomUUID } from 'node:crypto';
import { ColaNotificaciones } from '../../src/infrastructure/queue/ColaNotificaciones';
import type { EventoEstadoEntrada } from '../../src/domain/entities/Notificacion';
import { esperarHasta } from '../helpers/esperar';

function evento(entradaId: number): EventoEstadoEntrada {
  return {
    entradaId,
    productorId: 1,
    estadoAnterior: 'En_Anden',
    estadoNuevo: 'Pesada_Aprobada',
    actorId: 1,
    ocurridoEn: new Date().toISOString(),
  };
}

describe('Cola de notificaciones (BullMQ): resiliencia', () => {
  const colas: ColaNotificaciones[] = [];

  function crear(
    procesar: (e: EventoEstadoEntrada) => Promise<unknown>,
    intentos: number,
  ): ColaNotificaciones {
    const id = randomUUID();
    const cola = new ColaNotificaciones(procesar, {
      nombre: `prueba-${id}`,
      nombreMuertas: `prueba-muertas-${id}`,
      intentos,
      backoffMs: 50,
    });
    colas.push(cola);
    return cola;
  }

  afterEach(async () => {
    await Promise.all(colas.splice(0).map((c) => c.cerrar()));
  });

  it('procesa un evento encolado (ack)', async () => {
    const recibidos: EventoEstadoEntrada[] = [];
    const cola = crear(async (e) => void recibidos.push(e), 3);
    cola.iniciarWorker();

    await cola.notificarCambioEstado(evento(10));
    await esperarHasta(() => recibidos.length === 1);

    expect(recibidos[0]?.entradaId).toBe(10);
    await esperarHasta(async () => (await cola.estado()).principal.completed === 1);
    expect((await cola.estado()).muertas.waiting).toBe(0);
  });

  it('reintenta con espera exponencial hasta que el procesador funciona', async () => {
    let llamadas = 0;
    const cola = crear(async () => {
      llamadas += 1;
      if (llamadas < 3) throw new Error(`fallo temporal ${llamadas}`);
    }, 4);
    cola.iniciarWorker();

    await cola.notificarCambioEstado(evento(20));
    await esperarHasta(async () => (await cola.estado()).principal.completed === 1);

    expect(llamadas).toBe(3);
    expect((await cola.estado()).muertas.waiting).toBe(0);
  });

  it('al agotar los reintentos manda el trabajo a la cola de mensajes muertos', async () => {
    let llamadas = 0;
    const cola = crear(async () => {
      llamadas += 1;
      throw new Error('siempre falla');
    }, 3);
    cola.iniciarWorker();

    await cola.notificarCambioEstado(evento(30));
    await esperarHasta(async () => (await cola.estado()).muertas.waiting === 1);

    expect(llamadas).toBe(3);
    const estado = await cola.estado();
    expect(estado.principal.failed).toBe(1);
    expect(estado.principal.completed).toBe(0);
  });

  it('no encola dos veces el mismo cambio de estado', async () => {
    const recibidos: number[] = [];
    const cola = crear(async (e) => void recibidos.push(e.entradaId), 3);

    await cola.notificarCambioEstado(evento(40));
    await cola.notificarCambioEstado(evento(40));
    cola.iniciarWorker();

    await esperarHasta(async () => (await cola.estado()).principal.completed >= 1);
    await new Promise((resolver) => setTimeout(resolver, 300));
    expect(recibidos).toEqual([40]);
  });

  it('si no se puede encolar (Redis caído) procesa el evento en el momento', async () => {
    const recibidos: number[] = [];
    const cola = new ColaNotificaciones(async (e) => void recibidos.push(e.entradaId), {
      colaPrueba: {
        add: () => Promise.reject(new Error('Redis caído')),
      },
    });
    await cola.notificarCambioEstado(evento(50));
    expect(recibidos).toEqual([50]);
  });
});
