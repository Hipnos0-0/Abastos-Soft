import { ESTADOS_ENTRADA, type EstadoEntrada } from './entities/Negocio';
import type { Rol } from './Rol';

/**
 * Máquina de estados finita de una entrada de consignación.
 * El flujo es lineal: cada estado solo puede avanzar al siguiente, sin saltos ni retrocesos.
 *
 *   En_Anden → Pesada_Aprobada → En_Venta_Bodega → Vendida_Total → Liquidada_Productor
 */
const SIGUIENTE: Readonly<Record<EstadoEntrada, EstadoEntrada | null>> = {
  En_Anden: 'Pesada_Aprobada',
  Pesada_Aprobada: 'En_Venta_Bodega',
  En_Venta_Bodega: 'Vendida_Total',
  Vendida_Total: 'Liquidada_Productor',
  Liquidada_Productor: null,
};

/** Segmento de la URL (PATCH /entradaconsignaciones/:id/<segmento>) → estado destino. */
export const RUTA_A_ESTADO: Readonly<Record<string, EstadoEntrada>> = {
  en_anden: 'En_Anden',
  pesada_aprobada: 'Pesada_Aprobada',
  en_venta_bodega: 'En_Venta_Bodega',
  vendida_total: 'Vendida_Total',
  liquidada_productor: 'Liquidada_Productor',
};

/** Quién puede llevar una entrada a cada estado (RBAC de la transición). */
export const ROLES_POR_DESTINO: Readonly<Record<EstadoEntrada, readonly Rol[]>> = {
  En_Anden: ['administrador_bodega', 'encargado_anden'],
  Pesada_Aprobada: ['administrador_bodega', 'cajero_bascula'],
  En_Venta_Bodega: ['administrador_bodega', 'encargado_anden'],
  Vendida_Total: ['administrador_bodega', 'cajero_bascula'],
  Liquidada_Productor: ['administrador_bodega'],
};

/** Roles que reciben la notificación cuando una entrada llega a cada estado. */
export const ROLES_A_NOTIFICAR: Readonly<Record<EstadoEntrada, readonly Rol[]>> = {
  En_Anden: ['administrador_bodega', 'encargado_anden'],
  Pesada_Aprobada: ['administrador_bodega', 'encargado_anden'],
  En_Venta_Bodega: ['administrador_bodega', 'cajero_bascula'],
  Vendida_Total: ['administrador_bodega', 'cajero_bascula'],
  Liquidada_Productor: ['administrador_bodega'],
};

export function esEstadoEntrada(valor: unknown): valor is EstadoEntrada {
  return typeof valor === 'string' && (ESTADOS_ENTRADA as readonly string[]).includes(valor);
}

export function siguienteEstado(actual: EstadoEntrada): EstadoEntrada | null {
  return SIGUIENTE[actual];
}

export function transicionValida(actual: EstadoEntrada, destino: EstadoEntrada): boolean {
  return SIGUIENTE[actual] === destino;
}
