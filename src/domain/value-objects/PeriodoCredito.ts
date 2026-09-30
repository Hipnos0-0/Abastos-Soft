export class PeriodoCredito {
  private constructor(
    private readonly fechaInicio: Date,
    private readonly plazoDias: number,
  ) {}

  static crear(fechaInicio: Date, plazoDias: number): PeriodoCredito {
    if (plazoDias <= 0) throw new Error('El plazo de crédito debe ser mayor a cero días');
    return new PeriodoCredito(fechaInicio, plazoDias);
  }

  fechaLimite(): Date {
    const limite = new Date(this.fechaInicio);
    limite.setDate(limite.getDate() + this.plazoDias);
    return limite;
  }

  estaVencido(fechaActual: Date = new Date()): boolean {
    return fechaActual > this.fechaLimite();
  }

  renovar(fechaActual: Date = new Date()): PeriodoCredito {
    return new PeriodoCredito(fechaActual, this.plazoDias);
  }
}