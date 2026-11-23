import type {
  AuditLog,
  EventoDominio,
  ProyeccionEntrada,
} from '../../domain/entities/Trazabilidad';

export interface Paginacion {
  page: number;
  limit: number;
}

export interface FiltroAuditoria {
  entidad?: string;
  entidadId?: number;
  usuarioId?: number;
  accion?: string;
  desde?: string;
  hasta?: string;
}

export interface FiltroEventos {
  tipo?: string;
  agregado?: string;
  agregadoId?: number;
  desde?: string;
  hasta?: string;
}

export interface FiltroProyeccion {
  estado?: string;
  productorId?: number;
}

export interface Resultado<T> {
  data: T[];
  total: number;
}

/** Lado de consulta de la bitácora: solo lectura, nunca modifica. */
export interface ITrazabilidadLectura {
  listarAuditoria(f: FiltroAuditoria, p: Paginacion): Promise<Resultado<AuditLog>>;
  listarEventos(f: FiltroEventos, p: Paginacion): Promise<Resultado<EventoDominio>>;
}

/** Modelo de lectura proyectado (CQRS). */
export interface IProyeccion {
  /** Recalcula la fila de una entrada a partir del modelo de escritura. */
  refrescarEntrada(entradaId: number): Promise<void>;
  /** Reconstruye toda la proyección (arranque o recuperación). */
  reconstruir(): Promise<number>;
  listar(f: FiltroProyeccion, p: Paginacion): Promise<Resultado<ProyeccionEntrada>>;
}
