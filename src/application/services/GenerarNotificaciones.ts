import type { EventoEstadoEntrada } from '../../domain/entities/Notificacion';
import { ROLES_A_NOTIFICAR } from '../../domain/maquinaEstados';
import type { IDestinatarios, INotificacionRepository } from '../ports/INotificacionRepository';

/**
 * Convierte un evento de cambio de estado en una notificación por cada usuario interesado.
 * Lo ejecuta el worker de la cola; si lanza un error, la cola reintenta el trabajo.
 */
export class GenerarNotificaciones {
  constructor(
    private readonly destinatarios: IDestinatarios,
    private readonly repositorio: INotificacionRepository,
  ) {}

  async ejecutar(evento: EventoEstadoEntrada): Promise<number> {
    const usuarios = await this.destinatarios.idsPorRol(ROLES_A_NOTIFICAR[evento.estadoNuevo]);
    if (usuarios.length === 0) return 0;
    return this.repositorio.crearParaUsuarios(usuarios, {
      tipo: 'entrada.estado',
      titulo: `Entrada #${evento.entradaId}: ${evento.estadoNuevo}`,
      mensaje: `La entrada #${evento.entradaId} pasó de ${evento.estadoAnterior} a ${evento.estadoNuevo}.`,
      datos: { ...evento },
    });
  }
}
