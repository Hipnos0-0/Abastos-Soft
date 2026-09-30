import { Dinero } from '../value-objects/Dinero';
import { PeriodoCredito } from '../value-objects/PeriodoCredito';

export class Cliente {
  private constructor(
    public readonly id: number,
    public readonly nombre: string,
    private readonly limiteCredito: Dinero,
    private saldoUsado: Dinero,
    private periodoCredito: PeriodoCredito,
  ) {}

  static crear(datos: {
    id: number;
    nombre: string;
    limiteCreditoPesos: number;
    plazoDias: number;
    fechaInicioCredito?: Date;
  }): Cliente {
    if (!datos.nombre.trim()) throw new Error('El nombre del cliente es obligatorio');

    return new Cliente(
      datos.id,
      datos.nombre,
      Dinero.desdePesos(datos.limiteCreditoPesos),
      Dinero.desdePesos(0),
      PeriodoCredito.crear(datos.fechaInicioCredito ?? new Date(), datos.plazoDias),
    );
  }

  puedeComprar(montoCompra: Dinero, fechaActual: Date = new Date()): { permitido: boolean; motivo?: string } {
    if (this.periodoCredito.estaVencido(fechaActual)) {
      return { permitido: false, motivo: 'Cliente bloqueado: plazo de crédito vencido, debe liquidar antes de comprar de nuevo' };
    }

    const saldoResultante = this.saldoUsado.sumar(montoCompra);
    if (saldoResultante.esMayorQue(this.limiteCredito)) {
      return { permitido: false, motivo: 'Cliente bloqueado: la compra excede el límite de crédito disponible' };
    }

    return { permitido: true };
  }

  registrarCompra(monto: Dinero, fechaActual: Date = new Date()): void {
    const estado = this.puedeComprar(monto, fechaActual);
    if (!estado.permitido) throw new Error(estado.motivo);
    this.saldoUsado = this.saldoUsado.sumar(monto);
  }

  liquidarSaldo(fechaActual: Date = new Date()): void {
    this.saldoUsado = Dinero.desdePesos(0);
    this.periodoCredito = this.periodoCredito.renovar(fechaActual);
  }

    toJSON() {
    return {
      id: this.id,
      nombre: this.nombre,
      limiteCredito: this.limiteCredito.aPesos(),
      saldoUsado: this.saldoUsado.aPesos(),
      fechaLimitePago: this.periodoCredito.fechaLimite().toISOString(),
      vencido: this.periodoCredito.estaVencido(),
    };
  }
}