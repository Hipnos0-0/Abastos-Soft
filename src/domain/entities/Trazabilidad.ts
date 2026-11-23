/** Quién hace una operación y desde dónde (para la bitácora de auditoría). */
export interface ContextoActor {
  actorId: number | null;
  ip: string | null;
}

/** Hecho que se registra dentro de la misma transacción que el cambio de negocio. */
export interface Traza {
  entidad: string;
  entidadId: number;
  accion: string;
  previo: Record<string, unknown> | null;
  posterior: Record<string, unknown> | null;
  actorId: number | null;
  ip: string | null;
  evento: { tipo: string; datos: Record<string, unknown> };
}

export interface AuditLog {
  id: number;
  usuarioId: number | null;
  ip: string | null;
  entidad: string;
  entidadId: number;
  accion: string;
  estadoPrevio: Record<string, unknown> | null;
  estadoPosterior: Record<string, unknown> | null;
  creadoEn: Date;
}

export interface EventoDominio {
  id: number;
  tipo: string;
  agregado: string;
  agregadoId: number;
  datos: Record<string, unknown>;
  usuarioId: number | null;
  creadoEn: Date;
}

/** Modelo de lectura (CQRS): una fila por entrada con todo calculado de antemano. */
export interface ProyeccionEntrada {
  entradaId: number;
  productorId: number;
  productorNombre: string;
  estado: string;
  fecha: string;
  totalLotes: number;
  totalCajas: number;
  cajasVendidas: number;
  cajasDisponibles: number;
  totalVendido: number;
  actualizadoEn: Date;
}
