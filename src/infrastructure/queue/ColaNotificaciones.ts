import { Queue, Worker, type ConnectionOptions, type Job } from 'bullmq';
import type { INotificador } from '../../application/ports/INotificador';
import type { EventoEstadoEntrada } from '../../domain/entities/Notificacion';
import { env } from '../../config/env';

export const COLA_NOTIFICACIONES = 'notificaciones';
export const COLA_MUERTAS = 'notificaciones-muertas';
const TRABAJO = 'entrada-estado';

type Procesador = (evento: EventoEstadoEntrada) => Promise<unknown>;

export interface OpcionesCola {
  nombre?: string;
  nombreMuertas?: string;
  intentos?: number;
  backoffMs?: number;
  concurrencia?: number;
  /** Solo para pruebas: reemplaza la cola real (por ejemplo, para simular que Redis cae). */
  colaPrueba?: Pick<Queue, 'add'>;
}

export interface ConteoCola {
  nombre: string;
  waiting: number;
  active: number;
  delayed: number;
  completed: number;
  failed: number;
}

/** Convierte REDIS_URL en las opciones de conexión que usa BullMQ (host, puerto, base lógica). */
function conexion(extra: Record<string, unknown>): ConnectionOptions {
  const url = new URL(env.redisUrl);
  const db = Number(url.pathname.replace('/', '')) || 0;
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    db,
    ...extra,
  };
}

function conLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, rechazar) => {
    temporizador = setTimeout(() => rechazar(new Error('Redis no respondió a tiempo')), ms);
  });
  return Promise.race([promesa, limite]).finally(() => clearTimeout(temporizador));
}

/**
 * Cola de notificaciones con BullMQ.
 *  - Productor: encola el evento y responde sin esperar al worker.
 *  - Resiliencia: reintentos con espera exponencial; al agotarlos el trabajo pasa a la cola de
 *    mensajes muertos (DLQ) con el motivo del fallo. Si Redis no está disponible al encolar,
 *    el evento se procesa en el momento para no perder la notificación.
 *  - Consumidor: el worker confirma (ack) el trabajo al terminar bien y lo marca fallido (nack)
 *    si el procesador lanza un error.
 */
export class ColaNotificaciones implements INotificador {
  private cola: Pick<Queue, 'add'> | null;
  private colaReal: Queue | null = null;
  private muertas: Queue | null = null;
  private worker: Worker | null = null;
  private readonly nombre: string;
  private readonly nombreMuertas: string;
  private readonly intentos: number;
  private readonly backoffMs: number;
  private readonly concurrencia: number;

  constructor(
    private readonly procesar: Procesador,
    opciones: OpcionesCola = {},
  ) {
    this.nombre = opciones.nombre ?? COLA_NOTIFICACIONES;
    this.nombreMuertas = opciones.nombreMuertas ?? COLA_MUERTAS;
    this.intentos = opciones.intentos ?? env.notificaciones.intentos;
    this.backoffMs = opciones.backoffMs ?? env.notificaciones.backoffMs;
    this.concurrencia = opciones.concurrencia ?? env.notificaciones.concurrencia;
    this.cola = opciones.colaPrueba ?? null;
  }

  private obtenerCola(): Pick<Queue, 'add'> {
    if (!this.cola) {
      // Sin cola offline: si Redis está caído, add() falla rápido en vez de quedarse esperando.
      this.colaReal = new Queue(this.nombre, {
        connection: conexion({ enableOfflineQueue: false }),
      });
      this.colaReal.on('error', () => undefined);
      this.cola = this.colaReal;
    }
    return this.cola;
  }

  private obtenerMuertas(): Queue {
    if (!this.muertas) {
      this.muertas = new Queue(this.nombreMuertas, { connection: conexion({}) });
      this.muertas.on('error', () => undefined);
    }
    return this.muertas;
  }

  async notificarCambioEstado(evento: EventoEstadoEntrada): Promise<void> {
    try {
      await conLimite(
        this.obtenerCola().add(TRABAJO, evento, {
          // Cada entrada llega a cada estado una sola vez: el id evita encolar duplicados.
          jobId: `entrada-${evento.entradaId}-${evento.estadoNuevo}`,
          attempts: this.intentos,
          backoff: { type: 'exponential', delay: this.backoffMs },
          removeOnComplete: { age: 3600, count: 1000 },
          removeOnFail: { count: 5000 },
        }),
        2000,
      );
    } catch {
      // Redis no disponible: se procesa en el momento (degradado, pero sin perder el aviso).
      await this.procesar(evento);
    }
  }

  /** Arranca el consumidor. Se llama desde el proceso HTTP (o desde las pruebas). */
  iniciarWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker<EventoEstadoEntrada>(
      this.nombre,
      async (trabajo: Job<EventoEstadoEntrada>) => {
        await this.procesar(trabajo.data);
      },
      {
        connection: conexion({ maxRetriesPerRequest: null }),
        concurrency: this.concurrencia,
      },
    );
    worker.on('error', () => undefined);
    worker.on('failed', (trabajo, error) => {
      if (!trabajo) return;
      const maximo = trabajo.opts.attempts ?? 1;
      if (trabajo.attemptsMade < maximo) return; // todavía quedan reintentos
      void this.enviarAMuertas(trabajo, error);
    });
    this.worker = worker;
    return worker;
  }

  private async enviarAMuertas(trabajo: Job<EventoEstadoEntrada>, error: Error): Promise<void> {
    try {
      await this.obtenerMuertas().add(
        'muerto',
        {
          original: trabajo.data,
          trabajoId: trabajo.id,
          intentos: trabajo.attemptsMade,
          motivo: error.message,
          fallidoEn: new Date().toISOString(),
        },
        { removeOnComplete: false, removeOnFail: false },
      );
    } catch {
      /* el trabajo sigue en la lista de fallidos de la cola principal */
    }
  }

  async estado(): Promise<{ principal: ConteoCola; muertas: ConteoCola }> {
    this.obtenerCola();
    const principal = this.colaReal;
    const muertas = this.obtenerMuertas();
    const contar = async (cola: Queue | null, nombre: string): Promise<ConteoCola> => {
      const c = cola
        ? await cola.getJobCounts('waiting', 'active', 'delayed', 'completed', 'failed')
        : {};
      return {
        nombre,
        waiting: c.waiting ?? 0,
        active: c.active ?? 0,
        delayed: c.delayed ?? 0,
        completed: c.completed ?? 0,
        failed: c.failed ?? 0,
      };
    };
    return {
      principal: await contar(principal, this.nombre),
      muertas: await contar(muertas, this.nombreMuertas),
    };
  }

  async cerrar(): Promise<void> {
    await this.worker?.close();
    await this.colaReal?.close();
    await this.muertas?.close();
    this.worker = null;
    this.colaReal = null;
    this.muertas = null;
    this.cola = null;
  }
}
