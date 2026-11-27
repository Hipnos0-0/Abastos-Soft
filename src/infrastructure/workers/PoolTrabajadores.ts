import { Worker } from 'node:worker_threads';
import { AppError } from '../../application/errors';

export interface OpcionesPool {
  /** Código que arranca cada hilo: ruta a un .js o, con `eval`, un script CommonJS. */
  archivo: string;
  eval?: boolean;
  tamano: number;
  /** Tiempo máximo por tarea; al vencer se termina el hilo y se crea uno nuevo. */
  timeoutMs: number;
}

export interface RespuestaPool<T> {
  resultado: T;
  hilo: number;
  ms: number;
}

interface Pendiente {
  tarea: unknown;
  transferibles: ArrayBuffer[];
  resolver: (valor: RespuestaPool<never>) => void;
  rechazar: (error: Error) => void;
}

interface EstadoHilo {
  actual: Pendiente | null;
  temporizador: NodeJS.Timeout | null;
}

interface MensajeHilo {
  ok: boolean;
  resultado?: unknown;
  error?: string;
  hilo: number;
  ms: number;
}

/**
 * Pool de Worker Threads con cola de tareas. Los hilos se crean bajo demanda (hasta `tamano`),
 * se reutilizan entre tareas y se reemplazan si fallan o vencen. Así el trabajo intensivo en CPU
 * no bloquea el event loop que atiende las peticiones HTTP.
 */
export class PoolTrabajadores {
  private readonly hilos = new Map<Worker, EstadoHilo>();
  private readonly libres: Worker[] = [];
  private readonly cola: Pendiente[] = [];
  private cerrado = false;
  private completadas = 0;
  private fallidas = 0;

  constructor(private readonly opciones: OpcionesPool) {}

  ejecutar<T>(tarea: unknown, transferibles: ArrayBuffer[] = []): Promise<RespuestaPool<T>> {
    if (this.cerrado)
      return Promise.reject(new AppError(503, 'El procesador de reportes está apagado'));
    return new Promise<RespuestaPool<T>>((resolver, rechazar) => {
      this.cola.push({
        tarea,
        transferibles,
        resolver: resolver as (valor: RespuestaPool<never>) => void,
        rechazar,
      });
      this.despachar();
    });
  }

  estado(): {
    tamano: number;
    creados: number;
    ocupados: number;
    enCola: number;
    completadas: number;
    fallidas: number;
  } {
    const ocupados = [...this.hilos.values()].filter((h) => h.actual !== null).length;
    return {
      tamano: this.opciones.tamano,
      creados: this.hilos.size,
      ocupados,
      enCola: this.cola.length,
      completadas: this.completadas,
      fallidas: this.fallidas,
    };
  }

  async cerrar(): Promise<void> {
    this.cerrado = true;
    for (const pendiente of this.cola.splice(0)) {
      pendiente.rechazar(new AppError(503, 'El procesador de reportes se está apagando'));
    }
    await Promise.all(
      [...this.hilos.entries()].map(async ([hilo, estado]) => {
        if (estado.temporizador) clearTimeout(estado.temporizador);
        estado.actual?.rechazar(new AppError(503, 'El procesador de reportes se está apagando'));
        estado.actual = null;
        await hilo.terminate();
      }),
    );
    this.hilos.clear();
    this.libres.length = 0;
  }

  private crearHilo(): Worker {
    const hilo = new Worker(this.opciones.archivo, { eval: this.opciones.eval ?? false });
    // Un hilo ocioso no debe impedir que el proceso termine
    hilo.unref();
    this.hilos.set(hilo, { actual: null, temporizador: null });

    hilo.on('message', (mensaje: MensajeHilo) => this.alResponder(hilo, mensaje));
    hilo.on('error', (error: unknown) =>
      this.alFallar(hilo, error instanceof Error ? error : new Error(String(error))),
    );
    hilo.on('exit', (codigo) => {
      if (this.hilos.has(hilo)) {
        this.alFallar(
          hilo,
          new Error(`El hilo trabajador terminó inesperadamente (código ${codigo})`),
        );
      }
    });
    return hilo;
  }

  private despachar(): void {
    while (this.cola.length > 0) {
      let hilo = this.libres.pop();
      if (!hilo && this.hilos.size < this.opciones.tamano) hilo = this.crearHilo();
      if (!hilo) return; // todos ocupados: la tarea espera en cola

      const pendiente = this.cola.shift() as Pendiente;
      const estado = this.hilos.get(hilo) as EstadoHilo;
      estado.actual = pendiente;
      estado.temporizador = setTimeout(
        () => this.alVencer(hilo as Worker),
        this.opciones.timeoutMs,
      );
      hilo.ref(); // mientras trabaja, mantiene vivo al proceso
      hilo.postMessage({ tarea: pendiente.tarea }, pendiente.transferibles);
    }
  }

  private liberar(hilo: Worker, estado: EstadoHilo): void {
    if (estado.temporizador) clearTimeout(estado.temporizador);
    estado.temporizador = null;
    estado.actual = null;
    hilo.unref();
    this.libres.push(hilo);
  }

  private alResponder(hilo: Worker, mensaje: MensajeHilo): void {
    const estado = this.hilos.get(hilo);
    const pendiente = estado?.actual;
    if (!estado || !pendiente) return;
    this.liberar(hilo, estado);
    if (mensaje.ok) {
      this.completadas += 1;
      pendiente.resolver({
        resultado: mensaje.resultado as never,
        hilo: mensaje.hilo,
        ms: mensaje.ms,
      });
    } else {
      this.fallidas += 1;
      pendiente.rechazar(new Error(mensaje.error ?? 'Error desconocido en el hilo trabajador'));
    }
    this.despachar();
  }

  private alFallar(hilo: Worker, error: Error): void {
    const estado = this.hilos.get(hilo);
    if (!estado) return;
    if (estado.temporizador) clearTimeout(estado.temporizador);
    this.hilos.delete(hilo);
    const indice = this.libres.indexOf(hilo);
    if (indice >= 0) this.libres.splice(indice, 1);
    void hilo.terminate();
    if (estado.actual) {
      this.fallidas += 1;
      estado.actual.rechazar(error);
    }
    this.despachar();
  }

  private alVencer(hilo: Worker): void {
    const estado = this.hilos.get(hilo);
    const pendiente = estado?.actual;
    if (!estado || !pendiente) return;
    this.hilos.delete(hilo);
    this.fallidas += 1;
    void hilo.terminate();
    pendiente.rechazar(new AppError(504, 'El reporte tardó demasiado en generarse'));
    this.despachar();
  }
}
