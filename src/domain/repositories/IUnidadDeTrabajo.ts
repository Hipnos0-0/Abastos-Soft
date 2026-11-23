import type {
  EntradaConsignacion,
  EstadoEntrada,
  LiquidacionProductor,
  TarimaLote,
  TipoPago,
  VentaMayoreo,
} from '../entities/Negocio';
import type { Traza } from '../entities/Trazabilidad';

export interface NuevaEntrada {
  productorId: number;
  fecha?: string;
  observaciones: string | null;
}

export interface NuevoLote {
  productoId: number;
  cantidadCajas: number;
  pesoKg: number | null;
  precioUnitario: number | null;
  frescura: number;
}

export interface NuevaVenta {
  tarimaLoteId: number;
  cantidadCajas: number;
  precioUnitario: number;
  total: number;
  tipoPago: TipoPago;
  clienteNombre: string | null;
  fecha?: Date;
}

export interface NuevaLiquidacion {
  productorId: number;
  entradaId: number;
  totalBruto: number;
  comisionPorcentaje: number;
  comision: number;
  mermas: number;
  anticipos: number;
  descuentos: number;
  totalNeto: number;
}

/** Operaciones disponibles dentro de una transacción de base de datos. */
export interface ITransaccionNegocio {
  crearEntrada(datos: NuevaEntrada): Promise<EntradaConsignacion>;
  crearLote(entradaId: number, productorId: number, datos: NuevoLote): Promise<TarimaLote>;
  /** Bloquea la fila hasta terminar la transacción (SELECT ... FOR UPDATE). */
  bloquearEntrada(id: number): Promise<EntradaConsignacion | null>;
  bloquearLote(id: number): Promise<TarimaLote | null>;
  bloquearLotesDeEntrada(entradaId: number): Promise<TarimaLote[]>;
  estadoEntrada(id: number): Promise<EstadoEntrada | null>;
  cajasVendidas(loteId: number): Promise<number>;
  totalVendidoDeEntrada(entradaId: number): Promise<number>;
  crearVenta(datos: NuevaVenta): Promise<VentaMayoreo>;
  crearLiquidacion(datos: NuevaLiquidacion): Promise<LiquidacionProductor>;
  marcarEntradaLiquidada(id: number): Promise<void>;
  /** Bitácora de auditoría + evento de dominio, en la misma transacción que el cambio. */
  registrarTraza(traza: Traza): Promise<void>;
}

/** Unidad de trabajo: todo lo que ocurre en `trabajo` se confirma junto o se revierte junto. */
export interface IUnidadDeTrabajo {
  ejecutar<T>(trabajo: (tx: ITransaccionNegocio) => Promise<T>): Promise<T>;
}

/** Operaciones que necesita la máquina de estados dentro de una transacción. */
export interface ITransaccionEstados {
  bloquearEntrada(id: number): Promise<EntradaConsignacion | null>;
  actualizarEstadoEntrada(id: number, estado: EstadoEntrada): Promise<void>;
  existeLiquidacion(entradaId: number): Promise<boolean>;
  registrarTraza(traza: Traza): Promise<void>;
}

export interface IUnidadDeTrabajoEstados {
  ejecutar<T>(trabajo: (tx: ITransaccionEstados) => Promise<T>): Promise<T>;
}
