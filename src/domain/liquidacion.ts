export interface DatosLiquidacion {
  /** Total vendido de la mercancía del productor. */
  totalBruto: number;
  /** Porcentaje (0 a 100) que se queda la bodega. */
  comisionPorcentaje: number;
  /** Monto descontado por mermas de pesaje. */
  mermas: number;
  /** Monto de anticipos entregados al productor. */
  anticipos: number;
}

export interface ResultadoLiquidacion extends DatosLiquidacion {
  comision: number;
  descuentos: number;
  /** Puede ser negativo: el llamador decide si lo rechaza. */
  totalNeto: number;
}

const aCentavos = (monto: number): number => Math.round(monto * 100);
const aPesos = (centavos: number): number => centavos / 100;

/**
 * Calcula la liquidación de un productor. Trabaja en centavos enteros
 * para evitar errores de coma flotante: neto = bruto - comisión - mermas - anticipos.
 */
export function calcularLiquidacion(datos: DatosLiquidacion): ResultadoLiquidacion {
  const bruto = aCentavos(datos.totalBruto);
  const comision = Math.round((bruto * datos.comisionPorcentaje) / 100);
  const mermas = aCentavos(datos.mermas);
  const anticipos = aCentavos(datos.anticipos);
  const descuentos = comision + mermas + anticipos;
  return {
    totalBruto: aPesos(bruto),
    comisionPorcentaje: datos.comisionPorcentaje,
    comision: aPesos(comision),
    mermas: aPesos(mermas),
    anticipos: aPesos(anticipos),
    descuentos: aPesos(descuentos),
    totalNeto: aPesos(bruto - descuentos),
  };
}

/** Total de una venta: cajas x precio unitario, redondeado a centavos. */
export function calcularTotalVenta(cantidadCajas: number, precioUnitario: number): number {
  return aPesos(Math.round(cantidadCajas * aCentavos(precioUnitario)));
}
