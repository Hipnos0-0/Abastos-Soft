/** Filtros comunes de los reportes. Las fechas son AAAA-MM-DD (zona horaria de la Ciudad de México). */
export interface FiltroReporte {
  desde?: string;
  hasta?: string;
  productorId?: number;
  productoId?: number;
}

export type Agrupacion = 'dia' | 'semana' | 'mes';

/** Una venta con los datos de su lote, producto y productor ya resueltos. */
export interface VentaDetalle {
  id: number;
  /** Día de la venta (AAAA-MM-DD) en la zona horaria de la bodega. */
  dia: string;
  cajas: number;
  precioUnitario: number;
  total: number;
  tipoPago: string;
  productoId: number;
  producto: string;
  productorId: number;
  productor: string;
  frescura: number;
}

export interface OpcionesAnalitica {
  agruparPor: Agrupacion;
  /** Periodos a proyectar hacia adelante (0 desactiva la proyección). */
  periodosProyeccion: number;
}

export interface ResumenEstadistico {
  transacciones: number;
  cajas: number;
  total: number;
  ticketPromedio: number;
  mediana: number;
  desviacionEstandar: number;
  minimo: number;
  maximo: number;
  p90: number;
  p95: number;
}

export interface PuntoSerie {
  periodo: string;
  transacciones: number;
  cajas: number;
  total: number;
  /** Media móvil de 3 periodos sobre el total. */
  mediaMovil: number;
}

export interface FilaProducto {
  productoId: number;
  producto: string;
  cajas: number;
  total: number;
  precioPromedio: number;
  participacion: number;
  acumulada: number;
  /** Clasificación ABC (Pareto): A hasta 80 % acumulado, B hasta 95 %, C el resto. */
  clase: 'A' | 'B' | 'C';
}

export interface FilaProductor {
  productorId: number;
  productor: string;
  cajas: number;
  total: number;
  participacion: number;
}

export interface FilaTipoPago {
  tipoPago: string;
  transacciones: number;
  total: number;
  participacion: number;
}

export interface FilaFrescura {
  frescura: number;
  cajas: number;
  precioPromedio: number;
}

export interface VentaAtipica {
  id: number;
  dia: string;
  producto: string;
  total: number;
  zscore: number;
}

export interface Tendencia {
  /** Cambio promedio del total por periodo (pendiente de la regresión lineal). */
  pendiente: number;
  intercepto: number;
  /** Coeficiente de determinación (0 a 1). */
  r2: number;
  direccion: 'alza' | 'baja' | 'estable';
  proyeccion: Array<{ periodo: string; total: number }>;
}

export interface Analitica {
  agruparPor: Agrupacion;
  resumen: ResumenEstadistico;
  serie: PuntoSerie[];
  porProducto: FilaProducto[];
  porProductor: FilaProductor[];
  porTipoPago: FilaTipoPago[];
  porFrescura: FilaFrescura[];
  atipicas: VentaAtipica[];
  tendencia: Tendencia | null;
}

export interface BalanceVentas {
  transacciones: number;
  cajas: number;
  total: number;
  ticketPromedio: number;
  porTipoPago: Array<{ tipoPago: string; transacciones: number; total: number }>;
}

export interface BalanceInventario {
  entradasPorEstado: Array<{ estado: string; entradas: number }>;
  cajasRecibidas: number;
  cajasVendidas: number;
  cajasDisponibles: number;
  /** Peso de los lotes que sí tienen peso registrado (los demás cuentan como 0). */
  toneladasRecibidas: number;
  toneladasVendidas: number;
  /** Porcentaje de las cajas recibidas que ya se vendió. */
  rotacionPorcentaje: number;
}

export interface BalanceLiquidaciones {
  cantidad: number;
  totalBruto: number;
  comision: number;
  mermas: number;
  anticipos: number;
  descuentos: number;
  totalNeto: number;
}

export interface Balance {
  periodo: { desde: string | null; hasta: string | null };
  ventas: BalanceVentas;
  inventario: BalanceInventario;
  liquidaciones: BalanceLiquidaciones;
}

export interface BalanceProductor {
  productorId: number;
  productor: string;
  cajasRecibidas: number;
  cajasVendidas: number;
  toneladasRecibidas: number;
  toneladasVendidas: number;
  ventaBruta: number;
  comisionEstimada: number;
  comisionLiquidada: number;
  /** Mermas descontadas en las liquidaciones del productor. */
  mermaMonto: number;
  /** Mermas como porcentaje del total bruto liquidado. */
  margenMermaPorcentaje: number;
  netoLiquidado: number;
}

export interface BalanceProducto {
  productoId: number;
  producto: string;
  cajasRecibidas: number;
  toneladasRecibidas: number;
  cajasVendidas: number;
  toneladasVendidas: number;
  ventaBruta: number;
  precioPromedio: number;
  comisionEstimada: number;
  /** Mermas liquidadas asignadas al producto (proporcional a su venta dentro de cada entrada). */
  mermaMonto: number;
  /** Mermas asignadas como porcentaje del bruto liquidado del producto. */
  margenMermaPorcentaje: number;
}

/** Volumen físico: toneladas recibidas contra vendidas. */
export interface VolumenBodega {
  toneladasRecibidas: number;
  toneladasVendidas: number;
  toneladasDisponibles: number;
  /** Porcentaje del peso recibido que ya se vendió. */
  rotacionPorcentaje: number;
  /** Lotes recibidos sin peso registrado (no suman toneladas). */
  lotesSinPeso: number;
}

export interface BalanceBodega {
  periodo: { desde: string | null; hasta: string | null };
  comisionPorcentaje: number;
  volumen: VolumenBodega;
  resumen: {
    ventaBruta: number;
    /** Comisión que correspondería a toda la venta del periodo según el porcentaje vigente. */
    ingresoEstimadoBodega: number;
    /** Comisión neta de la bodega: la efectivamente cobrada en las liquidaciones emitidas. */
    comisionNeta: number;
    /** Comisión de ventas cuyas entradas todavía no se liquidan. */
    comisionPorLiquidar: number;
    mermaTotal: number;
    /** Mermas como porcentaje del total bruto liquidado. */
    margenMermaPorcentaje: number;
    netoLiquidadoProductores: number;
  };
  porProductor: BalanceProductor[];
  porProducto: BalanceProducto[];
}

export type TipoReporte = 'balance' | 'balance-bodega' | 'analitica' | 'completo';

/** Datos que se entregan al generador de Excel o PDF. */
export interface DatosExportacion {
  titulo: string;
  generadoEn: string;
  parametros: Record<string, string>;
  balance?: Balance;
  balanceBodega?: BalanceBodega;
  analitica?: Analitica;
}
