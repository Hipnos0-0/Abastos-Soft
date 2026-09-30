import { Venta } from '../entities/Venta';

export interface IVentaRepository {
  listarTodas(): Promise<Venta[]>;
  buscarPorId(id: number): Promise<Venta | null>;
  guardar(venta: Venta): Promise<void>;
  actualizar(venta: Venta): Promise<void>;
  eliminar(id: number): Promise<boolean>;
  siguienteId(): Promise<number>;
}