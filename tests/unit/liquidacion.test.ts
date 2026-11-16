import { calcularLiquidacion, calcularTotalVenta } from '../../src/domain/liquidacion';

describe('calcularLiquidacion', () => {
  it('descuenta comisión, mermas y anticipos del total vendido', () => {
    const r = calcularLiquidacion({
      totalBruto: 10000,
      comisionPorcentaje: 10,
      mermas: 200,
      anticipos: 2000,
    });
    expect(r.comision).toBe(1000);
    expect(r.descuentos).toBe(3200);
    expect(r.totalNeto).toBe(6800);
  });

  it('acepta una comisión distinta en cada liquidación', () => {
    const base = { totalBruto: 5000, mermas: 0, anticipos: 0 };
    expect(calcularLiquidacion({ ...base, comisionPorcentaje: 5 }).totalNeto).toBe(4750);
    expect(calcularLiquidacion({ ...base, comisionPorcentaje: 12.5 }).totalNeto).toBe(4375);
    expect(calcularLiquidacion({ ...base, comisionPorcentaje: 0 }).totalNeto).toBe(5000);
  });

  it('redondea a centavos sin errores de coma flotante', () => {
    const r = calcularLiquidacion({
      totalBruto: 0.3,
      comisionPorcentaje: 10,
      mermas: 0.1,
      anticipos: 0.2,
    });
    expect(r.comision).toBe(0.03);
    expect(r.descuentos).toBe(0.33);
    expect(r.totalNeto).toBe(-0.03);
  });

  it('devuelve un neto negativo cuando los descuentos superan lo vendido', () => {
    const r = calcularLiquidacion({
      totalBruto: 100,
      comisionPorcentaje: 10,
      mermas: 50,
      anticipos: 50,
    });
    expect(r.totalNeto).toBeLessThan(0);
  });
});

describe('calcularTotalVenta', () => {
  it('multiplica cajas por precio con precisión de centavos', () => {
    expect(calcularTotalVenta(40, 180.5)).toBe(7220);
    expect(calcularTotalVenta(3, 0.1)).toBe(0.3);
    expect(calcularTotalVenta(7, 19.99)).toBe(139.93);
  });
});
