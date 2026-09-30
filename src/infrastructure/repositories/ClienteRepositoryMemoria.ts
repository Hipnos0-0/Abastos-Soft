import { Cliente } from '../../domain/entities/Cliente';
import type { IClienteRepository } from '../../domain/repositories/IClienteRepository';

export class ClienteRepositoryMemoria implements IClienteRepository {
  private clientes: Cliente[] = [];
  private contador = 0;

  async buscarPorId(id: number): Promise<Cliente | null> {
    return this.clientes.find((c) => c.id === id) ?? null;
  }

  async guardar(cliente: Cliente): Promise<void> {
    const index = this.clientes.findIndex((c) => c.id === cliente.id);
    if (index === -1) this.clientes.push(cliente);
    else this.clientes[index] = cliente;
  }

  async siguienteId(): Promise<number> {
    this.contador += 1;
    return this.contador;
  }
}