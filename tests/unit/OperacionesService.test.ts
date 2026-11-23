import { AppError } from '../../src/application/errors';
import { OperacionesService } from '../../src/application/services/OperacionesService';
import type {
  EntradaConsignacion,
  LiquidacionProductor,
  TarimaLote,
  VentaMayoreo,
} from '../../src/domain/entities/Negocio';
import type { Traza } from '../../src/domain/entities/Trazabilidad';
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
  trazas: Traza[] = [];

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
  async registrarTraza(t: Traza): Promise<void> {
    this.trazas.push(t);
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

describe('OperacionesService: trazabilidad y proyección (e3.2)', () => {
  const actor = { actorId: 7, ip: '10.0.0.5' };

  function conProyeccion(falla = false) {
    const tx = new TransaccionEnMemoria();
    const uow: IUnidadDeTrabajo = { ejecutar: (trabajo) => trabajo(tx) };
    const refrescarEntrada = jest.fn().mockImplementation(async () => {
      if (falla) throw new Error('proyección caída');
    });
    const servicio = new OperacionesService(
      uow,
      { invalidar: jest.fn().mockResolvedValue(undefined) },
      { comisionPorDefecto: 10 },
      undefined,
      { refrescarEntrada, reconstruir: jest.fn(), listar: jest.fn() },
    );
    return { servicio, tx, refrescarEntrada };
  }

  it('registrar una entrada deja bitácora y evento con usuario e IP', async () => {
    const { servicio, tx } = conProyeccion();
    const e = await servicio.registrarEntrada(
      { productorId: 3, observaciones: null, lotes: [lote, lote] },
      actor,
    );
    expect(tx.trazas).toHaveLength(1);
    expect(tx.trazas[0]).toMatchObject({
      entidad: 'EntradaConsignacion',
      entidadId: e.id,
      accion: 'CREAR',
      previo: null,
      posterior: { estado: 'En_Anden', productorId: 3, lotes: 2 },
      actorId: 7,
      ip: '10.0.0.5',
      evento: { tipo: 'entrada.registrada', datos: { entradaId: e.id, totalCajas: 20 } },
    });
  });

  it('sin contexto, el actor queda vacío pero la traza se guarda', async () => {
    const { servicio, tx } = conProyeccion();
    await servicio.registrarEntrada({ productorId: 1, observaciones: null, lotes: [lote] });
    expect(tx.trazas[0]).toMatchObject({ actorId: null, ip: null });
  });

  it('una venta registra su traza y refresca la proyección de su entrada', async () => {
    const { servicio, tx, refrescarEntrada } = conProyeccion();
    const e = await servicio.registrarEntrada({
      productorId: 1,
      observaciones: null,
      lotes: [lote],
    });
    await servicio.registrarVenta(
      { tarimaLoteId: tx.lotes[0]!.id, cantidadCajas: 4, tipoPago: 'contado', clienteNombre: null },
      actor,
    );
    const traza = tx.trazas.at(-1)!;
    expect(traza).toMatchObject({
      entidad: 'VentaMayoreo',
      accion: 'CREAR',
      actorId: 7,
      evento: {
        tipo: 'venta.registrada',
        datos: { entradaId: e.id, cantidadCajas: 4, cajasRestantes: 6 },
      },
    });
    expect(refrescarEntrada).toHaveBeenLastCalledWith(e.id);
  });

  it('una venta rechazada no deja ninguna traza', async () => {
    const { servicio, tx } = conProyeccion();
    await servicio.registrarEntrada({ productorId: 1, observaciones: null, lotes: [lote] });
    const antes = tx.trazas.length;
    await expect(
      servicio.registrarVenta(
        {
          tarimaLoteId: tx.lotes[0]!.id,
          cantidadCajas: 999,
          tipoPago: 'contado',
          clienteNombre: null,
        },
        actor,
      ),
    ).rejects.toMatchObject({ status: 409 });
    expect(tx.trazas).toHaveLength(antes);
  });

  it('liquidar registra la liquidación y el cambio de estado con previo y posterior', async () => {
    const { servicio, tx } = conProyeccion();
    const e = await servicio.registrarEntrada({
      productorId: 1,
      observaciones: null,
      lotes: [lote],
    });
    await servicio.registrarVenta(
      { tarimaLoteId: tx.lotes[0]!.id, cantidadCajas: 5, tipoPago: 'contado', clienteNombre: null },
      actor,
    );
    await servicio.liquidar({ entradaId: e.id, mermas: 0, anticipos: 0 }, actor);
    const [liq, estado] = tx.trazas.slice(-2);
    expect(liq).toMatchObject({ entidad: 'LiquidacionProductor', accion: 'CREAR' });
    expect(estado).toMatchObject({
      entidad: 'EntradaConsignacion',
      accion: 'CAMBIAR_ESTADO',
      previo: { estado: 'En_Anden' },
      posterior: { estado: 'Liquidada_Productor' },
      evento: { tipo: 'entrada.estado_cambiado' },
    });
  });

  it('si la proyección falla, la operación igual se confirma', async () => {
    const { servicio, tx } = conProyeccion(true);
    const e = await servicio.registrarEntrada({
      productorId: 1,
      observaciones: null,
      lotes: [lote],
    });
    expect(e.id).toBeGreaterThan(0);
    expect(tx.trazas).toHaveLength(1);
  });
});
