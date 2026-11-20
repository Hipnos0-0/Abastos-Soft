import type { EstadoEntrada } from './Negocio';

export interface Notificacion {
  id: number;
  usuarioId: number;
  tipo: string;
  titulo: string;
  mensaje: string;
  datos: Record<string, unknown> | null;
  leida: boolean;
  creadoEn: Date;
}

/** Hecho de negocio que se publica en la cola cuando una entrada cambia de estado. */
export interface EventoEstadoEntrada {
  entradaId: number;
  productorId: number;
  estadoAnterior: EstadoEntrada;
  estadoNuevo: EstadoEntrada;
  /** Usuario que provocó el cambio. */
  actorId: number | null;
  ocurridoEn: string;
}
