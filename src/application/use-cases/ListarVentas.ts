import { Venta } from '../../domain/entities/Venta';
import type { IVentaRepository } from '../../domain/repositories/IVentaRepository';

export class ListarVentas {
  constructor(private readonly ventaRepository: IVentaRepository) {}

  async ejecutar(): Promise<Venta[]> {
    return this.ventaRepository.listarTodas();
  }
}