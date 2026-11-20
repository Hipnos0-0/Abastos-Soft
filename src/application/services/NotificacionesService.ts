import type { Notificacion } from '../../domain/entities/Notificacion';
import { AppError } from '../errors';
import type {
  ConsultaNotificaciones,
  INotificacionRepository,
} from '../ports/INotificacionRepository';

export interface PaginaNotificaciones {
  data: Notificacion[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/** Bandeja de notificaciones de cada usuario: solo ve y modifica las suyas. */
export class NotificacionesService {
  constructor(private readonly repositorio: INotificacionRepository) {}

  async listar(usuarioId: number, consulta: ConsultaNotificaciones): Promise<PaginaNotificaciones> {
    const { data, total } = await this.repositorio.listar(usuarioId, consulta);
    return {
      data,
      page: consulta.page,
      limit: consulta.limit,
      total,
      totalPages: Math.ceil(total / consulta.limit),
    };
  }

  contarNoLeidas(usuarioId: number): Promise<number> {
    return this.repositorio.contarNoLeidas(usuarioId);
  }

  async marcarLeida(id: number, usuarioId: number): Promise<Notificacion> {
    const notificacion = await this.repositorio.marcarLeida(id, usuarioId);
    if (!notificacion) throw new AppError(404, 'Notificación no encontrada');
    return notificacion;
  }

  marcarTodasLeidas(usuarioId: number): Promise<number> {
    return this.repositorio.marcarTodasLeidas(usuarioId);
  }
}
