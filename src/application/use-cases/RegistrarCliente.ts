import { Cliente } from '../../domain/entities/Cliente';
import type { IClienteRepository } from '../../domain/repositories/IClienteRepository';

interface RegistrarClienteInput {
  nombre: string;
  limiteCreditoPesos: number;
  plazoDias: number;
}

export class RegistrarCliente {
  constructor(private readonly clienteRepository: IClienteRepository & { siguienteId(): Promise<number> }) {}

  async ejecutar(input: RegistrarClienteInput): Promise<Cliente> {
    const id = await this.clienteRepository.siguienteId();
    const cliente = Cliente.crear({ id, nombre: input.nombre, limiteCreditoPesos: input.limiteCreditoPesos, plazoDias: input.plazoDias });
    await this.clienteRepository.guardar(cliente);
    return cliente;
  }
}