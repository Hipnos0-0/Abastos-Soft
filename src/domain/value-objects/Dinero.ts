export class Dinero {
  private readonly centavos: number;

  private constructor(centavos: number) {
    this.centavos = centavos;
  }

  static desdePesos(pesos: number): Dinero {
    if (pesos < 0 || !Number.isFinite(pesos)) {
      throw new Error('El monto no puede ser negativo ni inválido');
    }
    return new Dinero(Math.round(pesos * 100));
  }

  sumar(otro: Dinero): Dinero {
    return new Dinero(this.centavos + otro.centavos);
  }

  multiplicarPor(factor: number): Dinero {
    if (factor < 0) throw new Error('El factor no puede ser negativo');
    return new Dinero(Math.round(this.centavos * factor));
  }

  esMayorQue(otro: Dinero): boolean {
    return this.centavos > otro.centavos;
  }

  aPesos(): number {
    return this.centavos / 100;
  }

  toString(): string {
    return `$${this.aPesos().toFixed(2)}`;
  }
}