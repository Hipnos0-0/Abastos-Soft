import type { EntradaConsignacion, EstadoEntrada } from '../../domain/entities/Negocio';
import type { IUnidadDeTrabajoEstados } from '../../domain/repositories/IUnidadDeTrabajo';
import { siguienteEstado, transicionValida } from '../../domain/maquinaEstados';
import { AppError } from '../errors';
import type { IInvalidadorCache } from '../ports/IInvalidadorCache';
import type { INotificador } from '../ports/INotificador';
import type { IProyeccion } from '../ports/ITrazabilidad';

export type EntradaConTransicion = EntradaConsignacion & { estadoAnterior: EstadoEntrada };

/**
 * Aplica las transiciones de la máquina de estados de una entrada. La entrada se bloquea
 * (FOR UPDATE) mientras se valida y se cambia, así que dos peticiones simultáneas no pueden
 * aplicar la misma transición dos veces.
 */
export class EstadoEntradaService {
  constructor(
    private readonly unidadDeTrabajo: IUnidadDeTrabajoEstados,
    private readonly invalidador: IInvalidadorCache,
    private readonly notificador: INotificador,
    private readonly proyeccion?: IProyeccion,
  ) {}

  async cambiarEstado(
    entradaId: number,
    destino: EstadoEntrada,
    actorId: number | null,
    ip: string | null = null,
  ): Promise<EntradaConTransicion> {
    const resultado = await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const entrada = await tx.bloquearEntrada(entradaId);
      if (!entrada) throw new AppError(404, 'Entrada no encontrada');

      const estadoAnterior = entrada.estado; // se guarda antes de modificar nada
      if (!transicionValida(estadoAnterior, destino)) {
        const permitido = siguienteEstado(estadoAnterior);
        throw new AppError(
          422,
          permitido
            ? `Transición no permitida: de ${estadoAnterior} solo se puede pasar a ${permitido}`
            : `Transición no permitida: ${estadoAnterior} es un estado final`,
          { estadoActual: estadoAnterior, estadoSolicitado: destino, permitido },
        );
      }

      if (destino === 'Liquidada_Productor' && !(await tx.existeLiquidacion(entrada.id))) {
        throw new AppError(
          422,
          'La entrada no tiene liquidación; regístrala con POST /api/v1/liquidaciones',
        );
      }

      await tx.actualizarEstadoEntrada(entrada.id, destino);
      await tx.registrarTraza({
        entidad: 'EntradaConsignacion',
        entidadId: entrada.id,
        accion: 'CAMBIAR_ESTADO',
        previo: { estado: estadoAnterior },
        posterior: { estado: destino },
        actorId,
        ip,
        evento: {
          tipo: 'entrada.estado_cambiado',
          datos: {
            entradaId: entrada.id,
            productorId: entrada.productorId,
            estadoAnterior,
            estadoNuevo: destino,
          },
        },
      });
      return { ...entrada, estado: destino, estadoAnterior };
    });

    await this.invalidador.invalidar(['entradaconsignaciones']);
    try {
      await this.proyeccion?.refrescarEntrada(resultado.id);
    } catch {
      /* la proyección se corrige en el siguiente cambio o al reconstruirla */
    }
    try {
      await this.notificador.notificarCambioEstado({
        entradaId: resultado.id,
        productorId: resultado.productorId,
        estadoAnterior: resultado.estadoAnterior,
        estadoNuevo: destino,
        actorId,
        ocurridoEn: new Date().toISOString(),
      });
    } catch {
      /* el cambio ya quedó confirmado: una notificación fallida nunca debe revertirlo */
    }
    return resultado;
  }
}
