import { Venta } from '../../domain/entities/Venta';
import type { IVentaRepository } from '../../domain/repositories/IVentaRepository';

export class VentaRepositoryMemoria implements IVentaRepository {
  private ventas: Venta[] = [];
  private contador = 0;

  async listarTodas(): Promise<Venta[]> {
    return this.ventas;
  }

  async buscarPorId(id: number): Promise<Venta | null> {
    return this.ventas.find((v) => v.id === id) ?? null;
  }

  async guardar(venta: Venta): Promise<void> {
    this.ventas.push(venta);
  }

  async eliminar(id: number): Promise<boolean> {
    const index = this.ventas.findIndex((v) => v.id === id);
    if (index === -1) return false;
    this.ventas.splice(index, 1);
    return true;
  }

  async siguienteId(): Promise<number> {
    this.contador += 1;
    return this.contador;
  }

  async actualizar(venta: Venta): Promise<void> {
  const index = this.ventas.findIndex((v) => v.id === venta.id);
  if (index === -1) throw new Error('Venta no encontrada');
  this.ventas[index] = venta;
}
}