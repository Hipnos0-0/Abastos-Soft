import type { EventoEstadoEntrada } from '../../domain/entities/Notificacion';

/** Publica un evento de negocio para que se convierta en notificaciones de forma asíncrona. */
export interface INotificador {
  notificarCambioEstado(evento: EventoEstadoEntrada): Promise<void>;
}
