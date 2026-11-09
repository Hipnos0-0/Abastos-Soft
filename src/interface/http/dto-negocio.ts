import { z } from 'zod';
import { ESTADOS_ENTRADA, TIPOS_PAGO } from '../../domain/entities/Negocio';

const idRef = z.number().int().positive();
const dinero = z.number().min(0).max(999_999_999);
const redondear = (n: number): number => Math.round(n * 100) / 100;

export const paginacionDto = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});

export const productorDto = z.object({
  nombre: z.string().trim().min(2).max(120),
  rfc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-ZÑ&]{3,4}\d{6}[A-Z0-9]{3}$/, 'RFC inválido'),
  telefono: z.string().trim().max(20).nullable().optional(),
});

export const productoAgricolaDto = z.object({
  nombre: z.string().trim().min(2).max(120),
  categoria: z.enum(['fruta', 'verdura', 'cebolla', 'otro']),
  unidad: z.enum(['caja', 'arpia', 'kg']),
});

export const entradaDto = z.object({
  productorId: idRef,
  fecha: z.iso.date().optional(),
  estado: z.enum(ESTADOS_ENTRADA).optional(),
  observaciones: z.string().trim().max(500).nullable().optional(),
});

export const tarimaLoteDto = z.object({
  entradaId: idRef,
  productoId: idRef,
  productorId: idRef,
  cantidadCajas: z.number().int().positive(),
  pesoKg: z.number().positive().max(99_999_999).nullable().optional(),
  precioUnitario: dinero.nullable().optional(),
  frescura: z.number().int().min(1).max(5).optional(),
});

const ventaBase = z.object({
  tarimaLoteId: idRef,
  cantidadCajas: z.number().int().positive(),
  precioUnitario: dinero,
  tipoPago: z.enum(TIPOS_PAGO),
  fecha: z.coerce.date().optional(),
  clienteNombre: z.string().trim().min(2).max(120).nullable().optional(),
});

/** El total lo calcula el servidor: cajas x precio. */
export const ventaCrearDto = ventaBase.transform((d) => ({
  ...d,
  total: redondear(d.cantidadCajas * d.precioUnitario),
}));

/** En una venta ya registrada solo se corrige forma de pago, cliente o fecha. */
export const ventaActualizarDto = ventaBase
  .pick({ tipoPago: true, clienteNombre: true, fecha: true })
  .partial();

const liquidacionBase = z.object({
  productorId: idRef,
  entradaId: idRef,
  fecha: z.iso.date().optional(),
  totalBruto: dinero,
  descuentos: dinero.default(0),
});

export const liquidacionCrearDto = liquidacionBase
  .refine((d) => d.descuentos <= d.totalBruto, {
    message: 'Los descuentos no pueden superar el total bruto',
    path: ['descuentos'],
  })
  .transform((d) => ({ ...d, totalNeto: redondear(d.totalBruto - d.descuentos) }));

export const liquidacionActualizarDto = liquidacionBase.pick({ fecha: true }).partial();
