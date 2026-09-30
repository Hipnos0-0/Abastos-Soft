import { Venta } from '../../domain/entities/Venta';
import { Dinero } from '../../domain/value-objects/Dinero';
import type { IVentaRepository } from '../../domain/repositories/IVentaRepository';
import type { IClienteRepository } from '../../domain/repositories/IClienteRepository';

interface CrearVentaInput {
  clienteId: number;
  producto: string;
  cantidad: number;
  precioUnitario: number;
}

export class CrearVenta {
  constructor(
    private readonly ventaRepository: IVentaRepository,
    private readonly clienteRepository: IClienteRepository,
  ) {}

  async ejecutar(input: CrearVentaInput): Promise<Venta> {
    const cliente = await this.clienteRepository.buscarPorId(input.clienteId);
    if (!cliente) throw new Error('Cliente no encontrado');

    const total = Dinero.desdePesos(input.precioUnitario).multiplicarPor(input.cantidad);

    const estado = cliente.puedeComprar(total);
    if (!estado.permitido) throw new Error(estado.motivo);

    const id = await this.ventaRepository.siguienteId();
    const venta = Venta.crear({
      id,
      cliente: cliente.nombre,
      producto: input.producto,
      cantidad: input.cantidad,
      precioUnitario: input.precioUnitario,
    });

    cliente.registrarCompra(total);
    await this.clienteRepository.guardar(cliente);
    await this.ventaRepository.guardar(venta);

    return venta;
  }
}