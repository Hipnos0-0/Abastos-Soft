export type Base = {
  id: number;
  creadoEn: Date;
  eliminadoEn: Date | null;
};

export const ESTADOS_ENTRADA = [
  'En_Anden',
  'Pesada_Aprobada',
  'En_Venta_Bodega',
  'Vendida_Total',
  'Liquidada_Productor',
] as const;
export type EstadoEntrada = (typeof ESTADOS_ENTRADA)[number];

export const TIPOS_PAGO = ['contado', 'credito'] as const;
export type TipoPago = (typeof TIPOS_PAGO)[number];

export type Productor = Base & {
  nombre: string;
  rfc: string;
  telefono: string | null;
};

export type ProductoAgricola = Base & {
  nombre: string;
  categoria: string;
  unidad: string;
};

export type EntradaConsignacion = Base & {
  productorId: number;
  fecha: string;
  estado: EstadoEntrada;
  observaciones: string | null;
  productor?: Productor;
};

export type TarimaLote = Base & {
  entradaId: number;
  productoId: number;
  productorId: number;
  cantidadCajas: number;
  pesoKg: number | null;
  precioUnitario: number | null;
  frescura: number;
  entrada?: EntradaConsignacion;
  producto?: ProductoAgricola;
  productor?: Productor;
};

export type VentaMayoreo = Base & {
  tarimaLoteId: number;
  cantidadCajas: number;
  precioUnitario: number;
  total: number;
  tipoPago: TipoPago;
  fecha: Date;
  clienteNombre: string | null;
  tarimaLote?: TarimaLote;
};

export type LiquidacionProductor = Base & {
  productorId: number;
  entradaId: number;
  fecha: string;
  totalBruto: number;
  comisionPorcentaje: number;
  comision: number;
  mermas: number;
  anticipos: number;
  descuentos: number;
  totalNeto: number;
  productor?: Productor;
  entrada?: EntradaConsignacion;
};
