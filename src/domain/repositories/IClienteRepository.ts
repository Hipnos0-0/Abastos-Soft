import { Cliente } from '../entities/Cliente';

export interface IClienteRepository {
  buscarPorId(id: number): Promise<Cliente | null>;
  guardar(cliente: Cliente): Promise<void>;
  siguienteId(): Promise<number>;
}