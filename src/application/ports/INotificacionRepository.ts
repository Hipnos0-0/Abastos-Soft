import type { Notificacion } from '../../domain/entities/Notificacion';

export interface NuevaNotificacion {
  tipo: string;
  titulo: string;
  mensaje: string;
  datos: Record<string, unknown> | null;
}

export interface ConsultaNotificaciones {
  page: number;
  limit: number;
  /** true = solo leídas, false = solo no leídas, undefined = todas. */
  leida?: boolean;
}

export interface INotificacionRepository {
  /** Crea una notificación por usuario, todas en una sola operación. */
  crearParaUsuarios(usuarioIds: number[], datos: NuevaNotificacion): Promise<number>;
  listar(
    usuarioId: number,
    consulta: ConsultaNotificaciones,
  ): Promise<{ data: Notificacion[]; total: number }>;
  contarNoLeidas(usuarioId: number): Promise<number>;
  marcarLeida(id: number, usuarioId: number): Promise<Notificacion | null>;
  marcarTodasLeidas(usuarioId: number): Promise<number>;
}

/** Resuelve a quién notificar. */
export interface IDestinatarios {
  idsPorRol(roles: readonly string[]): Promise<number[]>;
}
