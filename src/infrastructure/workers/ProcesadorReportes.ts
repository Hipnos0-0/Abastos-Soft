import { join } from 'node:path';
import os from 'node:os';
import type {
  Analitica,
  DatosExportacion,
  OpcionesAnalitica,
  VentaDetalle,
} from '../../domain/entities/Reportes';
import type {
  IProcesadorPesado,
  ResultadoPesado,
  TareaPesada,
} from '../../application/ports/IProcesadorPesado';
import { PoolTrabajadores, type OpcionesPool } from './PoolTrabajadores';

/**
 * Cuando el código corre desde TypeScript (tsx en desarrollo, ts-jest en pruebas) el hilo debe cargar
 * el archivo .ts con el registro de tsx; compilado (dist) carga directamente el .js.
 */
function opcionesDeArranque(): Pick<OpcionesPool, 'archivo' | 'eval'> {
  if (__filename.endsWith('.ts')) {
    const worker = join(__dirname, 'reportes.worker.ts');
    const codigo = `require(${JSON.stringify(require.resolve('tsx/cjs'))}); require(${JSON.stringify(worker)});`;
    return { archivo: codigo, eval: true };
  }
  return { archivo: join(__dirname, 'reportes.worker.js') };
}

/** Procesa los reportes pesados (estadística, Excel y PDF) en un pool de Worker Threads. */
export class ProcesadorReportes implements IProcesadorPesado {
  private pool: PoolTrabajadores | null = null;

  constructor(
    private readonly tamano = Math.max(1, Math.min(4, os.cpus().length - 1)),
    private readonly timeoutMs = 60_000,
  ) {}

  /** El pool se crea la primera vez que se necesita, no al arrancar el servidor. */
  private obtenerPool(): PoolTrabajadores {
    if (!this.pool) {
      this.pool = new PoolTrabajadores({
        ...opcionesDeArranque(),
        tamano: this.tamano,
        timeoutMs: this.timeoutMs,
      });
    }
    return this.pool;
  }

  private async ejecutar<T>(tarea: TareaPesada): Promise<ResultadoPesado<T>> {
    return this.obtenerPool().ejecutar<T>(tarea);
  }

  analizar(
    ventas: VentaDetalle[],
    opciones: OpcionesAnalitica,
  ): Promise<ResultadoPesado<Analitica>> {
    return this.ejecutar<Analitica>({ tipo: 'analitica', ventas, opciones });
  }

  async generarExcel(datos: DatosExportacion): Promise<ResultadoPesado<Buffer>> {
    const r = await this.ejecutar<Uint8Array>({ tipo: 'excel', datos });
    return { ...r, resultado: Buffer.from(r.resultado) };
  }

  async generarPdf(datos: DatosExportacion): Promise<ResultadoPesado<Buffer>> {
    const r = await this.ejecutar<Uint8Array>({ tipo: 'pdf', datos });
    return { ...r, resultado: Buffer.from(r.resultado) };
  }

  estado(): ReturnType<PoolTrabajadores['estado']> | null {
    return this.pool ? this.pool.estado() : null;
  }

  async cerrar(): Promise<void> {
    if (this.pool) await this.pool.cerrar();
    this.pool = null;
  }
}
