import { AppError } from '../../src/application/errors';
import { EstadoEntradaService } from '../../src/application/services/EstadoEntradaService';
import type { INotificador } from '../../src/application/ports/INotificador';
import type { EntradaConsignacion, EstadoEntrada } from '../../src/domain/entities/Negocio';
import type { EventoEstadoEntrada } from '../../src/domain/entities/Notificacion';
import type { Traza } from '../../src/domain/entities/Trazabilidad';
import type {
  ITransaccionEstados,
  IUnidadDeTrabajoEstados,
} from '../../src/domain/repositories/IUnidadDeTrabajo';

function entrada(estado: EstadoEntrada): EntradaConsignacion {
  return {
    id: 1,
    productorId: 7,
    fecha: '2026-11-19',
    estado,
    observaciones: null,
    creadoEn: new Date(),
    eliminadoEn: null,
  };
}

class UoWFalsa implements IUnidadDeTrabajoEstados {
  entradas = new Map<number, EntradaConsignacion>();
  liquidaciones = new Set<number>();
  fallarAlConfirmar = false;
  trazas: Traza[] = [];

  async ejecutar<T>(trabajo: (tx: ITransaccionEstados) => Promise<T>): Promise<T> {
    const copia = new Map([...this.entradas].map(([k, v]) => [k, { ...v }]));
    const tx: ITransaccionEstados = {
      bloquearEntrada: async (id) => copia.get(id) ?? null,
      actualizarEstadoEntrada: async (id, estado) => {
        const e = copia.get(id);
        if (e) e.estado = estado;
      },
      existeLiquidacion: async (id) => this.liquidaciones.has(id),
      registrarTraza: async (t) => {
        pendientes.push(t);
      },
    };
    const pendientes: Traza[] = [];
    const resultado = await trabajo(tx);
    if (this.fallarAlConfirmar) throw new Error('commit falló');
    this.trazas.push(...pendientes);
    this.entradas = copia; // "commit": si trabajo lanza, no se llega aquí (rollback)
    return resultado;
  }
}

describe('EstadoEntradaService', () => {
  let uow: UoWFalsa;
  let eventos: EventoEstadoEntrada[];
  let invalidados: string[][];
  let notificador: INotificador;
  let servicio: EstadoEntradaService;

  beforeEach(() => {
    uow = new UoWFalsa();
    eventos = [];
    invalidados = [];
    notificador = {
      notificarCambioEstado: async (e) => {
        eventos.push(e);
      },
    };
    servicio = new EstadoEntradaService(
      uow,
      {
        invalidar: async (r) => {
          invalidados.push(r);
        },
      },
      notificador,
    );
  });

  it('aplica la transición válida, invalida la caché y publica el evento', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    const r = await servicio.cambiarEstado(1, 'Pesada_Aprobada', 99);
    expect(r.estado).toBe('Pesada_Aprobada');
    expect(r.estadoAnterior).toBe('En_Anden');
    expect(uow.entradas.get(1)?.estado).toBe('Pesada_Aprobada');
    expect(invalidados).toEqual([['entradaconsignaciones']]);
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({
      entradaId: 1,
      productorId: 7,
      estadoAnterior: 'En_Anden',
      estadoNuevo: 'Pesada_Aprobada',
      actorId: 99,
    });
  });

  it('404 si la entrada no existe', async () => {
    await expect(servicio.cambiarEstado(5, 'Pesada_Aprobada', 1)).rejects.toMatchObject({
      status: 404,
    });
  });

  it('422 en un salto de estados, sin cambiar nada ni notificar', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    const error = await servicio.cambiarEstado(1, 'Vendida_Total', 1).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({
      status: 422,
      detalles: { estadoActual: 'En_Anden', permitido: 'Pesada_Aprobada' },
    });
    expect(uow.entradas.get(1)?.estado).toBe('En_Anden');
    expect(eventos).toHaveLength(0);
    expect(invalidados).toHaveLength(0);
  });

  it('422 al intentar salir del estado final', async () => {
    uow.entradas.set(1, entrada('Liquidada_Productor'));
    await expect(servicio.cambiarEstado(1, 'En_Anden', 1)).rejects.toMatchObject({ status: 422 });
  });

  it('422 al liquidar sin una liquidación registrada, y 200 cuando ya existe', async () => {
    uow.entradas.set(1, entrada('Vendida_Total'));
    await expect(servicio.cambiarEstado(1, 'Liquidada_Productor', 1)).rejects.toMatchObject({
      status: 422,
    });
    uow.liquidaciones.add(1);
    const r = await servicio.cambiarEstado(1, 'Liquidada_Productor', 1);
    expect(r.estado).toBe('Liquidada_Productor');
  });

  it('si la transacción falla al confirmar, no se notifica', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    uow.fallarAlConfirmar = true;
    await expect(servicio.cambiarEstado(1, 'Pesada_Aprobada', 1)).rejects.toThrow('commit falló');
    expect(eventos).toHaveLength(0);
    expect(uow.entradas.get(1)?.estado).toBe('En_Anden');
  });

  it('un fallo del notificador no revierte ni rompe el cambio de estado', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    const roto = new EstadoEntradaService(
      uow,
      { invalidar: async () => undefined },
      {
        notificarCambioEstado: async () => {
          throw new Error('cola caída');
        },
      },
    );
    const r = await roto.cambiarEstado(1, 'Pesada_Aprobada', 1);
    expect(r.estado).toBe('Pesada_Aprobada');
    expect(uow.entradas.get(1)?.estado).toBe('Pesada_Aprobada');
  });

  it('registra la traza con estado previo y posterior, usuario e IP', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    await servicio.cambiarEstado(1, 'Pesada_Aprobada', 5, '192.168.1.9');
    expect(uow.trazas).toHaveLength(1);
    expect(uow.trazas[0]).toMatchObject({
      entidad: 'EntradaConsignacion',
      entidadId: 1,
      accion: 'CAMBIAR_ESTADO',
      previo: { estado: 'En_Anden' },
      posterior: { estado: 'Pesada_Aprobada' },
      actorId: 5,
      ip: '192.168.1.9',
      evento: {
        tipo: 'entrada.estado_cambiado',
        datos: { estadoAnterior: 'En_Anden', estadoNuevo: 'Pesada_Aprobada' },
      },
    });
  });

  it('una transición rechazada o revertida no deja traza', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    await servicio.cambiarEstado(1, 'Vendida_Total', 1).catch(() => undefined);
    uow.fallarAlConfirmar = true;
    await servicio.cambiarEstado(1, 'Pesada_Aprobada', 1).catch(() => undefined);
    expect(uow.trazas).toHaveLength(0);
  });

  it('refresca la proyección de lectura tras confirmar, y tolera que falle', async () => {
    uow.entradas.set(1, entrada('En_Anden'));
    const refrescarEntrada = jest.fn().mockRejectedValue(new Error('caída'));
    const conProyeccion = new EstadoEntradaService(
      uow,
      { invalidar: async () => undefined },
      notificador,
      { refrescarEntrada, reconstruir: jest.fn(), listar: jest.fn() },
    );
    const r = await conProyeccion.cambiarEstado(1, 'Pesada_Aprobada', 1);
    expect(r.estado).toBe('Pesada_Aprobada');
    expect(refrescarEntrada).toHaveBeenCalledWith(1);
  });
});
