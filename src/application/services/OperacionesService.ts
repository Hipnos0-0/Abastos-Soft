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
  ) {}

  /** Registra una entrada de consignación junto con todos sus lotes. */
  async registrarEntrada(datos: DatosEntrada): Promise<EntradaConLotes> {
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
      return { ...entrada, lotes };
    });
    await this.invalidador.invalidar(['entradaconsignaciones', 'tarimalotes']);
    return resultado;
  }

  /**
   * Vende cajas de un lote. El lote se bloquea (SELECT ... FOR UPDATE), así que dos ventas
   * simultáneas del mismo lote se atienden una tras otra y nunca se vende más de lo que hay.
   */
  async registrarVenta(datos: DatosVenta): Promise<VentaRegistrada> {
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
      return { ...creada, cajasRestantes: disponibles - datos.cantidadCajas };
    });
    await this.invalidador.invalidar(['ventamayoreos']);
    return venta;
  }

  /**
   * Liquida a un productor: bruto vendido menos comisión de bodega, mermas y anticipos.
   * Bloquea la entrada y sus lotes para que no entren ventas ni otra liquidación mientras se calcula.
   */
  async liquidar(datos: DatosLiquidacion): Promise<LiquidacionProductor> {
    let previo: { productorId: number; estado: EstadoEntrada } | null = null;
    const liquidacion = await this.unidadDeTrabajo.ejecutar(async (tx) => {
      const entrada = await tx.bloquearEntrada(datos.entradaId);
      if (!entrada) throw new AppError(404, 'Entrada no encontrada');
      if (entrada.estado === 'Liquidada_Productor') {
        throw new AppError(409, 'La entrada ya fue liquidada');
      }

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
      previo = { productorId: entrada.productorId, estado: entrada.estado };
      return creada;
    });
    await this.invalidador.invalidar(['liquidacionproductores', 'entradaconsignaciones']);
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
