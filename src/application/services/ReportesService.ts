import { threadId } from 'node:worker_threads';
import type { IProcesadorPesado } from '../ports/IProcesadorPesado';
import type { IReportesCache, IReportesRepositorio } from '../ports/IReportes';
import type {
  Agrupacion,
  Analitica,
  Balance,
  BalanceBodega,
  DatosExportacion,
  FiltroReporte,
  TipoReporte,
} from '../../domain/entities/Reportes';

export interface ParametrosAnalitica {
  filtro: FiltroReporte;
  agruparPor: Agrupacion;
  periodosProyeccion: number;
}

export interface RespuestaAnalitica {
  parametros: { filtro: FiltroReporte; agruparPor: Agrupacion; periodosProyeccion: number };
  analitica: Analitica;
  meta: {
    generadoEn: string;
    /** `hit` si el resultado salió de la caché de Redis, `miss` si se calculó en esta petición. */
    cache: 'hit' | 'miss';
    /** El cálculo corre en un Worker Thread, nunca en el hilo que atiende HTTP. */
    procesadoEnWorker: true;
    hiloPrincipal: number;
    hiloTrabajador: number;
    msCalculo: number;
    ventasProcesadas: number;
  };
}

export interface ArchivoExportado {
  contenido: Buffer;
  nombre: string;
  tipoMime: string;
}

const TITULOS: Record<TipoReporte, string> = {
  balance: 'Balance general',
  'balance-bodega': 'Balance de la bodega',
  analitica: 'Analítica de ventas',
  completo: 'Reporte completo',
};

const MIME = {
  excel: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pdf: 'application/pdf',
} as const;

/** Reportes de solo lectura: el trabajo pesado se delega al procesador (Worker Threads). */
export class ReportesService {
  constructor(
    private readonly repositorio: IReportesRepositorio,
    private readonly cache: IReportesCache,
    private readonly procesador: IProcesadorPesado,
    private readonly comisionPorcentaje: number,
    private readonly maxVentas: number,
  ) {}

  balance(filtro: FiltroReporte): Promise<Balance> {
    return this.cache.obtener('balance', filtro, () => this.repositorio.balance(filtro));
  }

  balanceBodega(filtro: FiltroReporte): Promise<BalanceBodega> {
    return this.cache.obtener('balance-bodega', { filtro, pct: this.comisionPorcentaje }, () =>
      this.repositorio.balanceBodega(filtro, this.comisionPorcentaje),
    );
  }

  async analitica(p: ParametrosAnalitica): Promise<RespuestaAnalitica> {
    let calculado = false;
    const datos = await this.cache.obtener('analitica', p, async () => {
      calculado = true;
      const ventas = await this.repositorio.ventasDetalle(p.filtro, this.maxVentas);
      const r = await this.procesador.analizar(ventas, {
        agruparPor: p.agruparPor,
        periodosProyeccion: p.periodosProyeccion,
      });
      return {
        analitica: r.resultado,
        hiloTrabajador: r.hilo,
        msCalculo: r.ms,
        ventasProcesadas: ventas.length,
      };
    });
    return {
      parametros: { ...p },
      analitica: datos.analitica,
      meta: {
        generadoEn: new Date().toISOString(),
        cache: calculado ? 'miss' : 'hit',
        procesadoEnWorker: true,
        hiloPrincipal: threadId,
        hiloTrabajador: datos.hiloTrabajador,
        msCalculo: datos.msCalculo,
        ventasProcesadas: datos.ventasProcesadas,
      },
    };
  }

  async exportar(
    formato: 'excel' | 'pdf',
    reporte: TipoReporte,
    p: ParametrosAnalitica,
  ): Promise<ArchivoExportado> {
    const quiereBalance = reporte === 'balance' || reporte === 'completo';
    const quiereBodega = reporte === 'balance-bodega' || reporte === 'completo';
    const quiereAnalitica = reporte === 'analitica' || reporte === 'completo';

    const [balance, balanceBodega, analitica] = await Promise.all([
      quiereBalance ? this.balance(p.filtro) : undefined,
      quiereBodega ? this.balanceBodega(p.filtro) : undefined,
      quiereAnalitica ? this.analitica(p).then((r) => r.analitica) : undefined,
    ]);

    const ahora = new Date();
    const datos: DatosExportacion = {
      titulo: `Abastos Soft · ${TITULOS[reporte]}`,
      generadoEn: ahora.toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }),
      parametros: {
        Periodo:
          p.filtro.desde || p.filtro.hasta
            ? `${p.filtro.desde ?? 'inicio'} a ${p.filtro.hasta ?? 'hoy'}`
            : 'Todo el historial',
        ...(p.filtro.productorId ? { Productor: `#${p.filtro.productorId}` } : {}),
        ...(p.filtro.productoId ? { Producto: `#${p.filtro.productoId}` } : {}),
      },
      balance,
      balanceBodega,
      analitica,
    };

    const r =
      formato === 'excel'
        ? await this.procesador.generarExcel(datos)
        : await this.procesador.generarPdf(datos);
    const sello = ahora.toISOString().slice(0, 10).replaceAll('-', '');
    return {
      contenido: r.resultado,
      nombre: `reporte-${reporte}-${sello}.${formato === 'excel' ? 'xlsx' : 'pdf'}`,
      tipoMime: MIME[formato],
    };
  }
}
