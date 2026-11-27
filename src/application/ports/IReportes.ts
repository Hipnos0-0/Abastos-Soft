import type {
  Balance,
  BalanceBodega,
  FiltroReporte,
  VentaDetalle,
} from '../../domain/entities/Reportes';

/** Consultas de lectura para los reportes (agregaciones hechas en la base de datos). */
export interface IReportesRepositorio {
  /** Ventas del periodo con su producto y productor; falla con 422 si superan `maximo` filas. */
  ventasDetalle(filtro: FiltroReporte, maximo: number): Promise<VentaDetalle[]>;
  balance(filtro: FiltroReporte): Promise<Balance>;
  balanceBodega(filtro: FiltroReporte, comisionPorcentaje: number): Promise<BalanceBodega>;
}

/** Caché de reportes (Cache-Aside con TTL); se invalida cuando cambian los datos de origen. */
export interface IReportesCache {
  obtener<T>(nombre: string, parametros: unknown, calcular: () => Promise<T>): Promise<T>;
}
