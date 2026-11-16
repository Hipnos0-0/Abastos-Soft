import { AppError } from '../../src/application/errors';
import { OperacionesService } from '../../src/application/services/OperacionesService';
import type {
  EntradaConsignacion,
  LiquidacionProductor,
  TarimaLote,
  VentaMayoreo,
} from '../../src/domain/entities/Negocio';
import type {
  ITransaccionNegocio,
  IUnidadDeTrabajo,
  NuevaEntrada,
  NuevaLiquidacion,
  NuevaVenta,
  NuevoLote,
} from '../../src/domain/repositories/IUnidadDeTrabajo';

const base = { creadoEn: new Date(), eliminadoEn: null };

/** Base de datos en memoria: suficiente para probar las reglas de negocio sin PostgreSQL. */
class TransaccionEnMemoria implements ITransaccionNegocio {
  entradas: EntradaConsignacion[] = [];
  lotes: TarimaLote[] = [];
  ventas: VentaMayoreo[] = [];
  liquidaciones: LiquidacionProductor[] = [];

  async crearEntrada(d: NuevaEntrada): Promise<EntradaConsignacion> {
    const e: EntradaConsignacion = {
      ...base,
      id: this.entradas.length + 1,
      productorId: d.productorId,
      fecha: d.fecha ?? '2026-11-15',
      estado: 'En_Anden',
      observaciones: d.observaciones,
    };
    this.entradas.push(e);
    return e;
  }
  async crearLote(entradaId: number, productorId: number, d: NuevoLote): Promise<TarimaLote> {
    const l: TarimaLote = { ...base, id: this.lotes.length + 1, entradaId, productorId, ...d };
    this.lotes.push(l);
    return l;
  }
  async bloquearEntrada(id: number): Promise<EntradaConsignacion | null> {
    return this.entradas.find((e) => e.id === id) ?? null;
  }
  async bloquearLote(id: number): Promise<TarimaLote | null> {
    return this.lotes.find((l) => l.id === id) ?? null;
  }
  async bloquearLotesDeEntrada(entradaId: number): Promise<TarimaLote[]> {
    return this.lotes.filter((l) => l.entradaId === entradaId);
  }
  async estadoEntrada(id: number) {
    return this.entradas.find((e) => e.id === id)?.estado ?? null;
  }
  async cajasVendidas(loteId: number): Promise<number> {
    return this.ventas
      .filter((v) => v.tarimaLoteId === loteId)
      .reduce((suma, v) => suma + v.cantidadCajas, 0);
  }
  async totalVendidoDeEntrada(entradaId: number): Promise<number> {
    const ids = this.lotes.filter((l) => l.entradaId === entradaId).map((l) => l.id);
    return this.ventas
      .filter((v) => ids.includes(v.tarimaLoteId))
      .reduce((suma, v) => suma + v.total, 0);
  }
  async crearVenta(d: NuevaVenta): Promise<VentaMayoreo> {
    const v: VentaMayoreo = {
      ...base,
      id: this.ventas.length + 1,
      ...d,
      fecha: d.fecha ?? new Date(),
    };
    this.ventas.push(v);
    return v;
  }
  async crearLiquidacion(d: NuevaLiquidacion): Promise<LiquidacionProductor> {
    const l: LiquidacionProductor = {
      ...base,
      id: this.liquidaciones.length + 1,
      fecha: '2026-11-15',
      ...d,
    };
    this.liquidaciones.push(l);
    return l;
  }
  async marcarEntradaLiquidada(id: number): Promise<void> {
    const e = this.entradas.find((x) => x.id === id);
    if (e) e.estado = 'Liquidada_Productor';
  }
}

function crearServicio(comisionPorDefecto = 10) {
  const tx = new TransaccionEnMemoria();
  const uow: IUnidadDeTrabajo = { ejecutar: (trabajo) => trabajo(tx) };
  const invalidar = jest.fn().mockResolvedValue(undefined);
  const servicio = new OperacionesService(uow, { invalidar }, { comisionPorDefecto });
  return { servicio, tx, invalidar };
}

const lote = { productoId: 1, cantidadCajas: 10, pesoKg: null, precioUnitario: 100, frescura: 3 };

describe('OperacionesService', () => {
  describe('registrarEntrada', () => {
    it('crea la entrada con sus lotes y descarta la caché afectada', async () => {
      const { servicio, tx, invalidar } = crearServicio();
      const r = await servicio.registrarEntrada({
        productorId: 1,
        observaciones: null,
        lotes: [lote, { ...lote, productoId: 2 }],
      });
      expect(r.estado).toBe('En_Anden');
      expect(r.lotes).toHaveLength(2);
      expect(tx.lotes.every((l) => l.productorId === 1)).toBe(true);
      expect(invalidar).toHaveBeenCalledWith(['entradaconsignaciones', 'tarimalotes']);
    });
  });

  describe('registrarVenta', () => {
    async function conLote() {
      const ctx = crearServicio();
      await ctx.servicio.registrarEntrada({ productorId: 1, observaciones: null, lotes: [lote] });
      return ctx;
    }

    it('calcula el total y reporta las cajas restantes', async () => {
      const { servicio } = await conLote();
      const venta = await servicio.registrarVenta({
        tarimaLoteId: 1,
        cantidadCajas: 4,
        tipoPago: 'contado',
        clienteNombre: null,
      });
      expect(venta.total).toBe(400);
      expect(venta.cajasRestantes).toBe(6);
    });

    it('rechaza con 409 vender más cajas de las disponibles', async () => {
      const { servicio } = await conLote();
      await servicio.registrarVenta({
        tarimaLoteId: 1,
        cantidadCajas: 8,
        tipoPago: 'contado',
        clienteNombre: null,
      });
      await expect(
        servicio.registrarVenta({
          tarimaLoteId: 1,
          cantidadCajas: 3,
          tipoPago: 'contado',
          clienteNombre: null,
        }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('responde 404 si el lote no existe', async () => {
      const { servicio } = crearServicio();
      await expect(
        servicio.registrarVenta({
          tarimaLoteId: 99,
          cantidadCajas: 1,
          tipoPago: 'contado',
          clienteNombre: null,
        }),
      ).rejects.toMatchObject({ status: 404 });
    });

    it('responde 422 si el lote no tiene precio y no se envía uno', async () => {
      const ctx = crearServicio();
      await ctx.servicio.registrarEntrada({
        productorId: 1,
        observaciones: null,
        lotes: [{ ...lote, precioUnitario: null }],
      });
      await expect(
        ctx.servicio.registrarVenta({
          tarimaLoteId: 1,
          cantidadCajas: 1,
          tipoPago: 'contado',
          clienteNombre: null,
        }),
      ).rejects.toMatchObject({ status: 422 });
    });

    it('rechaza ventas sobre una entrada ya liquidada', async () => {
      const { servicio, tx } = await conLote();
      await servicio.registrarVenta({
        tarimaLoteId: 1,
        cantidadCajas: 5,
        tipoPago: 'contado',
        clienteNombre: null,
      });
      await servicio.liquidar({ entradaId: 1, mermas: 0, anticipos: 0 });
      expect(tx.entradas[0].estado).toBe('Liquidada_Productor');
      await expect(
        servicio.registrarVenta({
          tarimaLoteId: 1,
          cantidadCajas: 1,
          tipoPago: 'contado',
          clienteNombre: null,
        }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('liquidar', () => {
    async function conVentas(comision = 10) {
      const ctx = crearServicio(comision);
      await ctx.servicio.registrarEntrada({ productorId: 1, observaciones: null, lotes: [lote] });
      await ctx.servicio.registrarVenta({
        tarimaLoteId: 1,
        cantidadCajas: 10,
        tipoPago: 'contado',
        clienteNombre: null,
      }); // total vendido: 1000
      return ctx;
    }

    it('usa la comisión por defecto de la bodega', async () => {
      const { servicio } = await conVentas(10);
      const l = await servicio.liquidar({ entradaId: 1, mermas: 50, anticipos: 150 });
      expect(l.comisionPorcentaje).toBe(10);
      expect(l.comision).toBe(100);
      expect(l.totalNeto).toBe(700);
    });

    it('permite indicar otra comisión en la petición', async () => {
      const { servicio } = await conVentas(10);
      const l = await servicio.liquidar({
        entradaId: 1,
        mermas: 0,
        anticipos: 0,
        comisionPorcentaje: 5,
      });
      expect(l.comision).toBe(50);
      expect(l.totalNeto).toBe(950);
    });

    it('responde 422 si los descuentos superan lo vendido', async () => {
      const { servicio, tx } = await conVentas();
      await expect(
        servicio.liquidar({ entradaId: 1, mermas: 500, anticipos: 600 }),
      ).rejects.toMatchObject({ status: 422 });
      expect(tx.liquidaciones).toHaveLength(0);
      expect(tx.entradas[0].estado).toBe('En_Anden');
    });

    it('responde 409 al liquidar dos veces la misma entrada', async () => {
      const { servicio } = await conVentas();
      await servicio.liquidar({ entradaId: 1, mermas: 0, anticipos: 0 });
      await expect(
        servicio.liquidar({ entradaId: 1, mermas: 0, anticipos: 0 }),
      ).rejects.toMatchObject({ status: 409 });
    });

    it('responde 404 si la entrada no existe y 422 si no tiene ventas', async () => {
      const { servicio } = crearServicio();
      await expect(servicio.liquidar({ entradaId: 7, mermas: 0, anticipos: 0 })).rejects.toThrow(
        AppError,
      );
      await servicio.registrarEntrada({ productorId: 1, observaciones: null, lotes: [lote] });
      await expect(
        servicio.liquidar({ entradaId: 1, mermas: 0, anticipos: 0 }),
      ).rejects.toMatchObject({ status: 422 });
    });
  });
});
