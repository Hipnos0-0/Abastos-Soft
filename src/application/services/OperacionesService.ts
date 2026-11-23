import type {
  EntradaConsignacion,
  EstadoEntrada,
  LiquidacionProductor,
  TarimaLote,
  TipoPago,
  VentaMayoreo,
} from '../../domain/entities/Negocio';
import type { IUnidadDeTrabajo, NuevoLote } from '../../domain/repositories/IUnidadDeTrabajo';
import { calcularLiquidacion, calcularTotalVenta } from '../../domain/liquidacion';
import type { IInvalidadorCache } from '../ports/IInvalidadorCache';
import type { INotificador } from '../ports/INotificador';
import type { IProyeccion } from '../ports/ITrazabilidad';
import type { ContextoActor } from '../../domain/entities/Trazabilidad';
import { AppError } from '../errors';

export interface DatosEntrada {
  productorId: number;
  fecha?: string;
  observaciones: string | null;
  lotes: NuevoLote[];
}

export interface DatosVenta {
  tarimaLoteId: number;
  cantidadCajas: number;
  /** Si no se envía, se usa el precio del lote. */
  precioUnitario?: number;
  tipoPago: TipoPago;
  clienteNombre: string | null;
  fecha?: Date;
}

export interface DatosLiquidacion {
  entradaId: number;
  mermas: number;
  anticipos: number;
  /** Si no se envía, se usa la comisión por defecto de la bodega. */
  comisionPorcentaje?: number;
}

const SIN_ACTOR: ContextoActor = { actorId: null, ip: null };

export type EntradaConLotes = EntradaConsignacion & { lotes: TarimaLote[] };
export type VentaRegistrada = VentaMayoreo & { cajasRestantes: number };

export interface ConfigOperaciones {
  comisionPorDefecto: number;
}

/**
 * Operaciones críticas del dominio. Cada una se ejecuta en una sola transacción:
 * si algo falla, no queda ningún cambio a medias.
 */
export class OperacionesService {
  constructor(
    private readonly unidadDeTrabajo: IUnidadDeTrabajo,
    private readonly invalidador: IInvalidadorCache,
    private readonly config: ConfigOperaciones,
    private readonly notificador?: INotificador,
    private readonly proyeccion?: IProyeccion,
  ) {}

  /** Mantiene al día el modelo de lectura (CQRS). Si falla, el siguiente cambio lo corrige. */
  private async refrescar(entradaId: number): Promise<void> {
    try {
      await this.proyeccion?.refrescarEntrada(entradaId);
    } catch {
      /* la operación ya quedó confirmada; la proyección se reconstruye al arrancar */
    }
  }

  /** Registra una entrada de consignación junto con todos sus lotes. */
  async registrarEntrada(
    datos: DatosEntrada,
    ctx: ContextoActor = SIN_ACTOR,
  ): Promise<EntradaConLotes> {
    const resultado = await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const entrada = await tx.crearEntrada({
        productorId: datos.productorId,
        fecha: datos.fecha,
        observaciones: datos.observaciones,
      });
      const lotes: TarimaLote[] = [];
      for (const lote of datos.lotes) {
        lotes.push(await tx.crearLote(entrada.id, entrada.productorId, lote));
      }
      const totalCajas = lotes.reduce((suma, l) => suma + l.cantidadCajas, 0);
      await tx.registrarTraza({
        entidad: 'EntradaConsignacion',
        entidadId: entrada.id,
        accion: 'CREAR',
        previo: null,
        posterior: {
          estado: entrada.estado,
          productorId: entrada.productorId,
          lotes: lotes.length,
        },
        ...ctx,
        evento: {
          tipo: 'entrada.registrada',
          datos: {
            entradaId: entrada.id,
            productorId: entrada.productorId,
            lotes: lotes.length,
            totalCajas,
          },
        },
      });
      return { ...entrada, lotes };
    });
    await this.invalidador.invalidar(['entradaconsignaciones', 'tarimalotes']);
    await this.refrescar(resultado.id);
    return resultado;
  }

  /**
   * Vende cajas de un lote. El lote se bloquea (SELECT ... FOR UPDATE), así que dos ventas
   * simultáneas del mismo lote se atienden una tras otra y nunca se vende más de lo que hay.
   */
  async registrarVenta(
    datos: DatosVenta,
    ctx: ContextoActor = SIN_ACTOR,
  ): Promise<VentaRegistrada> {
    let entradaId = 0;
    const venta = await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const lote = await tx.bloquearLote(datos.tarimaLoteId);
      if (!lote) throw new AppError(404, 'Lote no encontrado');

      const estado = await tx.estadoEntrada(lote.entradaId);
      if (estado === 'Liquidada_Productor') {
        throw new AppError(409, 'La entrada de este lote ya fue liquidada y no admite más ventas');
      }

      const vendidas = await tx.cajasVendidas(lote.id);
      const disponibles = lote.cantidadCajas - vendidas;
      if (datos.cantidadCajas > disponibles) {
        throw new AppError(409, `Stock insuficiente: quedan ${disponibles} cajas en el lote`, {
          disponibles,
        });
      }

      const precio = datos.precioUnitario ?? lote.precioUnitario;
      if (precio === null) {
        throw new AppError(422, 'El lote no tiene precio definido; envía precioUnitario');
      }

      const creada = await tx.crearVenta({
        tarimaLoteId: lote.id,
        cantidadCajas: datos.cantidadCajas,
        precioUnitario: precio,
        total: calcularTotalVenta(datos.cantidadCajas, precio),
        tipoPago: datos.tipoPago,
        clienteNombre: datos.clienteNombre,
        fecha: datos.fecha,
      });
      entradaId = lote.entradaId;
      const cajasRestantes = disponibles - datos.cantidadCajas;
      await tx.registrarTraza({
        entidad: 'VentaMayoreo',
        entidadId: creada.id,
        accion: 'CREAR',
        previo: null,
        posterior: {
          tarimaLoteId: lote.id,
          entradaId: lote.entradaId,
          cantidadCajas: datos.cantidadCajas,
          precioUnitario: precio,
          total: creada.total,
          tipoPago: datos.tipoPago,
        },
        ...ctx,
        evento: {
          tipo: 'venta.registrada',
          datos: {
            ventaId: creada.id,
            entradaId: lote.entradaId,
            tarimaLoteId: lote.id,
            cantidadCajas: datos.cantidadCajas,
            total: creada.total,
            cajasRestantes,
          },
        },
      });
      return { ...creada, cajasRestantes };
    });
    await this.invalidador.invalidar(['ventamayoreos']);
    await this.refrescar(entradaId);
    return venta;
  }

  /**
   * Liquida a un productor: bruto vendido menos comisión de bodega, mermas y anticipos.
   * Bloquea la entrada y sus lotes para que no entren ventas ni otra liquidación mientras se calcula.
   */
  async liquidar(
    datos: DatosLiquidacion,
    ctx: ContextoActor = SIN_ACTOR,
  ): Promise<LiquidacionProductor> {
    let previo: { productorId: number; estado: EstadoEntrada } | null = null;
    const liquidacion = await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const entrada = await tx.bloquearEntrada(datos.entradaId);
      if (!entrada) throw new AppError(404, 'Entrada no encontrada');
      if (entrada.estado === 'Liquidada_Productor') {
        throw new AppError(409, 'La entrada ya fue liquidada');
      }

      const estadoPrevio = entrada.estado; // se guarda antes de modificar nada
      await tx.bloquearLotesDeEntrada(entrada.id);
      const totalBruto = await tx.totalVendidoDeEntrada(entrada.id);
      if (totalBruto <= 0) throw new AppError(422, 'La entrada no tiene ventas que liquidar');

      const calculo = calcularLiquidacion({
        totalBruto,
        comisionPorcentaje: datos.comisionPorcentaje ?? this.config.comisionPorDefecto,
        mermas: datos.mermas,
        anticipos: datos.anticipos,
      });
      if (calculo.totalNeto < 0) {
        throw new AppError(422, 'Los descuentos superan el total vendido', {
          totalBruto: calculo.totalBruto,
          descuentos: calculo.descuentos,
        });
      }

      const creada = await tx.crearLiquidacion({
        productorId: entrada.productorId,
        entradaId: entrada.id,
        ...calculo,
      });
      await tx.marcarEntradaLiquidada(entrada.id);
      await tx.registrarTraza({
        entidad: 'LiquidacionProductor',
        entidadId: creada.id,
        accion: 'CREAR',
        previo: null,
        posterior: {
          entradaId: entrada.id,
          totalBruto: calculo.totalBruto,
          comision: calculo.comision,
          descuentos: calculo.descuentos,
          totalNeto: calculo.totalNeto,
        },
        ...ctx,
        evento: {
          tipo: 'liquidacion.registrada',
          datos: { liquidacionId: creada.id, entradaId: entrada.id, totalNeto: calculo.totalNeto },
        },
      });
      await tx.registrarTraza({
        entidad: 'EntradaConsignacion',
        entidadId: entrada.id,
        accion: 'CAMBIAR_ESTADO',
        previo: { estado: estadoPrevio },
        posterior: { estado: 'Liquidada_Productor' },
        ...ctx,
        evento: {
          tipo: 'entrada.estado_cambiado',
          datos: {
            entradaId: entrada.id,
            productorId: entrada.productorId,
            estadoAnterior: estadoPrevio,
            estadoNuevo: 'Liquidada_Productor',
          },
        },
      });
      previo = { productorId: entrada.productorId, estado: estadoPrevio };
      return creada;
    });
    await this.invalidador.invalidar(['liquidacionproductores', 'entradaconsignaciones']);
    await this.refrescar(liquidacion.entradaId);
    if (previo && this.notificador) {
      const { productorId, estado } = previo;
      try {
        await this.notificador.notificarCambioEstado({
          entradaId: liquidacion.entradaId,
          productorId,
          estadoAnterior: estado,
          estadoNuevo: 'Liquidada_Productor',
          actorId: null,
          ocurridoEn: new Date().toISOString(),
        });
      } catch {
        /* la liquidación ya quedó confirmada */
      }
    }
    return liquidacion;
  }
}
