import type { IVentaRepository } from '../../domain/repositories/IVentaRepository';

export class EliminarVenta {
  constructor(private readonly ventaRepository: IVentaRepository) {}

  async ejecutar(id: number): Promise<boolean> {
    return this.ventaRepository.eliminar(id);
  }
}