import { Dinero } from '../value-objects/Dinero';

export class Venta {
  private constructor(
    public readonly id: number,
    public readonly cliente: string,
    public readonly producto: string,
    public readonly cantidad: number,
    private readonly precioUnitario: Dinero,
  ) {}

  static crear(datos: { id: number; cliente: string; producto: string; cantidad: number; precioUnitario: number }): Venta {
    if (!datos.cliente.trim()) throw new Error('El cliente es obligatorio');
    if (!datos.producto.trim()) throw new Error('El producto es obligatorio');
    if (datos.cantidad <= 0) throw new Error('La cantidad debe ser mayor a cero');

    return new Venta(
      datos.id,
      datos.cliente,
      datos.producto,
      datos.cantidad,
      Dinero.desdePesos(datos.precioUnitario),
    );
  }

  calcularTotal(): Dinero {
    return this.precioUnitario.multiplicarPor(this.cantidad);
  }

  toJSON() {
    return {
      id: this.id,
      cliente: this.cliente,
      producto: this.producto,
      cantidad: this.cantidad,
      total: this.calcularTotal().aPesos(),
    };
  }
}