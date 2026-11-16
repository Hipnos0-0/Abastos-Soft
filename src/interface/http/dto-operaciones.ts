import { z } from 'zod';
import { TIPOS_PAGO } from '../../domain/entities/Negocio';

const idRef = z.number().int().positive();
const dinero = z.number().min(0).max(999_999_999);

/** Entrada de consignación con todos sus lotes (se guardan juntos o no se guarda nada). */
export const entradaOperacionDto = z.strictObject({
  productorId: idRef,
  fecha: z.iso.date().optional(),
  observaciones: z.string().trim().max(500).nullable().default(null),
  lotes: z
    .array(
      z.strictObject({
        productoId: idRef,
        cantidadCajas: z.number().int().positive().max(1_000_000),
        pesoKg: z.number().positive().max(99_999_999).nullable().default(null),
        precioUnitario: dinero.nullable().default(null),
        frescura: z.number().int().min(1).max(5).default(3),
      }),
    )
    .min(1, 'Debes registrar al menos un lote')
    .max(100),
});

/** Venta de cajas de un lote. El total lo calcula el servidor. */
export const ventaOperacionDto = z.strictObject({
  tarimaLoteId: idRef,
  cantidadCajas: z.number().int().positive().max(1_000_000),
  precioUnitario: dinero.optional(),
  tipoPago: z.enum(TIPOS_PAGO),
  fecha: z.coerce.date().optional(),
  clienteNombre: z.string().trim().min(2).max(120).nullable().default(null),
});

/** Liquidación de una entrada. La comisión es opcional: si falta se usa la de la bodega. */
export const liquidacionOperacionDto = z.strictObject({
  entradaId: idRef,
  mermas: dinero.default(0),
  anticipos: dinero.default(0),
  comisionPorcentaje: z.number().min(0).max(100).optional(),
});
