import { Venta } from '../../domain/entities/Venta';
import type { IVentaRepository } from '../../domain/repositories/IVentaRepository';

interface ActualizarVentaInput {
  cliente?: string;
  producto?: string;
  cantidad?: number;
  precioUnitario?: number;
}

export class ActualizarVenta {
  constructor(private readonly ventaRepository: IVentaRepository) {}

  async ejecutar(id: number, cambios: ActualizarVentaInput): Promise<Venta | null> {
    const ventaActual = await this.ventaRepository.buscarPorId(id);
    if (!ventaActual) return null;

    const actual = ventaActual.toJSON();
    const ventaNueva = Venta.crear({
      id,
      cliente: cambios.cliente ?? actual.cliente,
      producto: cambios.producto ?? actual.producto,
      cantidad: cambios.cantidad ?? actual.cantidad,
      precioUnitario: cambios.precioUnitario ?? actual.total / actual.cantidad,
    });

    await this.ventaRepository.actualizar(ventaNueva);
    return ventaNueva;
  }
}