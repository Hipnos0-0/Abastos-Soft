import { EntitySchema, type ValueTransformer } from 'typeorm';
import {
  ESTADOS_ENTRADA,
  TIPOS_PAGO,
  type EntradaConsignacion,
  type LiquidacionProductor,
  type ProductoAgricola,
  type Productor,
  type TarimaLote,
  type VentaMayoreo,
} from '../../domain/entities/Negocio';
import type { Notificacion } from '../../domain/entities/Notificacion';

const numerico: ValueTransformer = {
  to: (valor: number | null | undefined) => valor,
  from: (valor: string | null) => (valor === null ? null : Number(valor)),
};

const enLista = (columna: string, valores: readonly string[]): string =>
  `"${columna}" IN (${valores.map((v) => `'${v}'`).join(', ')})`;

const columnasBase = {
  id: { type: 'int', primary: true, generated: 'increment' },
  creadoEn: { name: 'creado_en', type: 'timestamptz', createDate: true },
  eliminadoEn: { name: 'eliminado_en', type: 'timestamptz', deleteDate: true, nullable: true },
} as const;

export const ProductorSchema = new EntitySchema<Productor>({
  name: 'Productor',
  tableName: 'productores',
  columns: {
    ...columnasBase,
    nombre: { type: 'varchar', length: 120 },
    rfc: { type: 'varchar', length: 13, unique: true },
    telefono: { type: 'varchar', length: 20, nullable: true },
  },
});

export const ProductoAgricolaSchema = new EntitySchema<ProductoAgricola>({
  name: 'ProductoAgricola',
  tableName: 'productos_agricolas',
  columns: {
    ...columnasBase,
    nombre: { type: 'varchar', length: 120, unique: true },
    categoria: { type: 'varchar', length: 30 },
    unidad: { type: 'varchar', length: 20 },
  },
});

export const EntradaConsignacionSchema = new EntitySchema<EntradaConsignacion>({
  name: 'EntradaConsignacion',
  tableName: 'entradas_consignacion',
  columns: {
    ...columnasBase,
    productorId: { name: 'productor_id', type: 'int' },
    fecha: { type: 'date', default: () => 'CURRENT_DATE' },
    estado: { type: 'varchar', length: 30, default: 'En_Anden' },
    observaciones: { type: 'text', nullable: true },
  },
  relations: {
    productor: {
      type: 'many-to-one',
      target: 'Productor',
      joinColumn: { name: 'productor_id' },
      onDelete: 'RESTRICT',
    },
  },
  checks: [{ name: 'CHK_entrada_estado', expression: enLista('estado', ESTADOS_ENTRADA) }],
  indices: [{ name: 'IDX_entradas_productor', columns: ['productorId'] }],
});

export const TarimaLoteSchema = new EntitySchema<TarimaLote>({
  name: 'TarimaLote',
  tableName: 'lotes',
  columns: {
    ...columnasBase,
    entradaId: { name: 'entrada_id', type: 'int' },
    productoId: { name: 'producto_id', type: 'int' },
    productorId: { name: 'productor_id', type: 'int' },
    cantidadCajas: { name: 'cantidad_cajas', type: 'int' },
    pesoKg: {
      name: 'peso_kg',
      type: 'numeric',
      precision: 10,
      scale: 2,
      nullable: true,
      transformer: numerico,
    },
    precioUnitario: {
      name: 'precio_unitario',
      type: 'numeric',
      precision: 12,
      scale: 2,
      nullable: true,
      transformer: numerico,
    },
    frescura: { type: 'smallint', default: 3 },
  },
  relations: {
    entrada: {
      type: 'many-to-one',
      target: 'EntradaConsignacion',
      joinColumn: { name: 'entrada_id' },
      onDelete: 'RESTRICT',
    },
    producto: {
      type: 'many-to-one',
      target: 'ProductoAgricola',
      joinColumn: { name: 'producto_id' },
      onDelete: 'RESTRICT',
    },
    productor: {
      type: 'many-to-one',
      target: 'Productor',
      joinColumn: { name: 'productor_id' },
      onDelete: 'RESTRICT',
    },
  },
  checks: [
    { name: 'CHK_lote_cajas', expression: '"cantidad_cajas" > 0' },
    { name: 'CHK_lote_frescura', expression: '"frescura" BETWEEN 1 AND 5' },
  ],
  indices: [
    // Índice compuesto B-Tree pedido en e1.2: lotes(producto_id, productor_id)
    { name: 'IDX_lotes_producto_productor', columns: ['productoId', 'productorId'] },
    { name: 'IDX_lotes_producto_frescura', columns: ['productoId', 'frescura'] },
    { name: 'IDX_lotes_entrada', columns: ['entradaId'] },
  ],
});

export const VentaMayoreoSchema = new EntitySchema<VentaMayoreo>({
  name: 'VentaMayoreo',
  tableName: 'ventas',
  columns: {
    ...columnasBase,
    tarimaLoteId: { name: 'tarima_lote_id', type: 'int' },
    cantidadCajas: { name: 'cantidad_cajas', type: 'int' },
    precioUnitario: {
      name: 'precio_unitario',
      type: 'numeric',
      precision: 12,
      scale: 2,
      transformer: numerico,
    },
    total: { type: 'numeric', precision: 14, scale: 2, transformer: numerico },
    tipoPago: { name: 'tipo_pago', type: 'varchar', length: 10 },
    fecha: { type: 'timestamptz', default: () => 'now()' },
    clienteNombre: { name: 'cliente_nombre', type: 'varchar', length: 120, nullable: true },
  },
  relations: {
    tarimaLote: {
      type: 'many-to-one',
      target: 'TarimaLote',
      joinColumn: { name: 'tarima_lote_id' },
      onDelete: 'RESTRICT',
    },
  },
  checks: [
    { name: 'CHK_venta_tipo_pago', expression: enLista('tipo_pago', TIPOS_PAGO) },
    { name: 'CHK_venta_cajas', expression: '"cantidad_cajas" > 0' },
  ],
  indices: [
    // Índice compuesto B-Tree pedido en e1.2: ventas(fecha, tipo_pago)
    { name: 'IDX_ventas_fecha_tipo_pago', columns: ['fecha', 'tipoPago'] },
    { name: 'IDX_ventas_lote', columns: ['tarimaLoteId'] },
  ],
});

export const LiquidacionProductorSchema = new EntitySchema<LiquidacionProductor>({
  name: 'LiquidacionProductor',
  tableName: 'liquidaciones_productor',
  columns: {
    ...columnasBase,
    productorId: { name: 'productor_id', type: 'int' },
    entradaId: { name: 'entrada_id', type: 'int' },
    fecha: { type: 'date', default: () => 'CURRENT_DATE' },
    totalBruto: {
      name: 'total_bruto',
      type: 'numeric',
      precision: 14,
      scale: 2,
      transformer: numerico,
    },
    comisionPorcentaje: {
      name: 'comision_porcentaje',
      type: 'numeric',
      precision: 5,
      scale: 2,
      default: 0,
      transformer: numerico,
    },
    comision: {
      type: 'numeric',
      precision: 14,
      scale: 2,
      default: 0,
      transformer: numerico,
    },
    mermas: {
      type: 'numeric',
      precision: 14,
      scale: 2,
      default: 0,
      transformer: numerico,
    },
    anticipos: {
      type: 'numeric',
      precision: 14,
      scale: 2,
      default: 0,
      transformer: numerico,
    },
    descuentos: {
      type: 'numeric',
      precision: 14,
      scale: 2,
      default: 0,
      transformer: numerico,
    },
    totalNeto: {
      name: 'total_neto',
      type: 'numeric',
      precision: 14,
      scale: 2,
      transformer: numerico,
    },
  },
  relations: {
    productor: {
      type: 'many-to-one',
      target: 'Productor',
      joinColumn: { name: 'productor_id' },
      onDelete: 'RESTRICT',
    },
    entrada: {
      type: 'many-to-one',
      target: 'EntradaConsignacion',
      joinColumn: { name: 'entrada_id' },
      onDelete: 'RESTRICT',
    },
  },
  checks: [
    { name: 'CHK_liquidacion_montos', expression: '"descuentos" >= 0 AND "total_neto" >= 0' },
    {
      name: 'CHK_liquidacion_comision',
      expression: '"comision_porcentaje" BETWEEN 0 AND 100 AND "comision" >= 0',
    },
  ],
  indices: [{ name: 'IDX_liquidaciones_productor', columns: ['productorId'] }],
});

/** Bandeja de notificaciones por usuario (se llena desde el worker de la cola). */
export const NotificacionSchema = new EntitySchema<Notificacion>({
  name: 'Notificacion',
  tableName: 'notificaciones',
  columns: {
    id: { type: 'int', primary: true, generated: 'increment' },
    usuarioId: { name: 'usuario_id', type: 'int' },
    tipo: { type: 'varchar', length: 40 },
    titulo: { type: 'varchar', length: 160 },
    mensaje: { type: 'text' },
    datos: { type: 'jsonb', nullable: true },
    leida: { type: 'boolean', default: false },
    creadoEn: { name: 'creado_en', type: 'timestamptz', createDate: true },
  },
  indices: [{ name: 'IDX_notificaciones_usuario', columns: ['usuarioId', 'leida', 'creadoEn'] }],
});

export const ESQUEMAS = [
  ProductorSchema,
  ProductoAgricolaSchema,
  EntradaConsignacionSchema,
  TarimaLoteSchema,
  VentaMayoreoSchema,
  LiquidacionProductorSchema,
  NotificacionSchema,
];
