import type {
  Agrupacion,
  Analitica,
  FilaFrescura,
  FilaProducto,
  FilaProductor,
  FilaTipoPago,
  OpcionesAnalitica,
  PuntoSerie,
  ResumenEstadistico,
  Tendencia,
  VentaAtipica,
  VentaDetalle,
} from '../entities/Reportes';

/** Funciones puras de estadística: no tocan base de datos ni red, así que corren igual en un hilo trabajador. */

const redondear = (n: number, decimales = 2): number => {
  const f = 10 ** decimales;
  return Math.round((n + Number.EPSILON) * f) / f;
};

const suma = (valores: number[]): number => valores.reduce((a, b) => a + b, 0);

/** Percentil por interpolación lineal sobre valores ya ordenados (p entre 0 y 100). */
export function percentil(ordenados: number[], p: number): number {
  if (ordenados.length === 0) return 0;
  if (ordenados.length === 1) return ordenados[0];
  const posicion = (p / 100) * (ordenados.length - 1);
  const bajo = Math.floor(posicion);
  const alto = Math.ceil(posicion);
  return ordenados[bajo] + (ordenados[alto] - ordenados[bajo]) * (posicion - bajo);
}

export function desviacionEstandar(valores: number[]): number {
  if (valores.length < 2) return 0;
  const media = suma(valores) / valores.length;
  const varianza = suma(valores.map((v) => (v - media) ** 2)) / (valores.length - 1);
  return Math.sqrt(varianza);
}

// ---- Fechas (AAAA-MM-DD) sin zona horaria: se calcula siempre en UTC para evitar desfases ----

function aFecha(dia: string): Date {
  return new Date(`${dia}T00:00:00.000Z`);
}

function aTexto(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

/** Lunes de la semana a la que pertenece el día. */
export function inicioDeSemana(dia: string): string {
  const fecha = aFecha(dia);
  const desfase = (fecha.getUTCDay() + 6) % 7; // lunes = 0
  fecha.setUTCDate(fecha.getUTCDate() - desfase);
  return aTexto(fecha);
}

export function periodoDe(dia: string, agruparPor: Agrupacion): string {
  if (agruparPor === 'mes') return dia.slice(0, 7);
  if (agruparPor === 'semana') return inicioDeSemana(dia);
  return dia;
}

/** Periodo siguiente al indicado, en la misma agrupación. */
export function siguientePeriodo(periodo: string, agruparPor: Agrupacion): string {
  if (agruparPor === 'mes') {
    const [anio, mes] = periodo.split('-').map(Number);
    const fecha = new Date(Date.UTC(anio, mes, 1)); // mes es base 1, así que "mes" ya es el siguiente
    return aTexto(fecha).slice(0, 7);
  }
  const fecha = aFecha(periodo);
  fecha.setUTCDate(fecha.getUTCDate() + (agruparPor === 'semana' ? 7 : 1));
  return aTexto(fecha);
}

// ---- Cálculos ----

export function resumir(ventas: VentaDetalle[]): ResumenEstadistico {
  const totales = ventas.map((v) => v.total).sort((a, b) => a - b);
  const total = suma(totales);
  return {
    transacciones: ventas.length,
    cajas: suma(ventas.map((v) => v.cajas)),
    total: redondear(total),
    ticketPromedio: ventas.length ? redondear(total / ventas.length) : 0,
    mediana: redondear(percentil(totales, 50)),
    desviacionEstandar: redondear(desviacionEstandar(totales)),
    minimo: totales.length ? redondear(totales[0]) : 0,
    maximo: totales.length ? redondear(totales[totales.length - 1]) : 0,
    p90: redondear(percentil(totales, 90)),
    p95: redondear(percentil(totales, 95)),
  };
}

export function construirSerie(ventas: VentaDetalle[], agruparPor: Agrupacion): PuntoSerie[] {
  const grupos = new Map<string, { transacciones: number; cajas: number; total: number }>();
  for (const v of ventas) {
    const periodo = periodoDe(v.dia, agruparPor);
    const g = grupos.get(periodo) ?? { transacciones: 0, cajas: 0, total: 0 };
    g.transacciones += 1;
    g.cajas += v.cajas;
    g.total += v.total;
    grupos.set(periodo, g);
  }
  const ordenados = [...grupos.entries()].sort(([a], [b]) => a.localeCompare(b));
  return ordenados.map(([periodo, g], i) => {
    const ventana = ordenados.slice(Math.max(0, i - 2), i + 1).map(([, x]) => x.total);
    return {
      periodo,
      transacciones: g.transacciones,
      cajas: g.cajas,
      total: redondear(g.total),
      mediaMovil: redondear(suma(ventana) / ventana.length),
    };
  });
}

export function rankingProductos(ventas: VentaDetalle[]): FilaProducto[] {
  const grupos = new Map<number, { producto: string; cajas: number; total: number }>();
  for (const v of ventas) {
    const g = grupos.get(v.productoId) ?? { producto: v.producto, cajas: 0, total: 0 };
    g.cajas += v.cajas;
    g.total += v.total;
    grupos.set(v.productoId, g);
  }
  const granTotal = suma([...grupos.values()].map((g) => g.total));
  let acumulado = 0;
  return [...grupos.entries()]
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([productoId, g]) => {
      acumulado += g.total;
      const porcentajeAcumulado = granTotal ? (acumulado / granTotal) * 100 : 0;
      // La clase depende del acumulado ANTES de sumar el producto: el que cruza el 80 % sigue siendo A
      const previo = granTotal ? ((acumulado - g.total) / granTotal) * 100 : 0;
      return {
        productoId,
        producto: g.producto,
        cajas: g.cajas,
        total: redondear(g.total),
        precioPromedio: g.cajas ? redondear(g.total / g.cajas) : 0,
        participacion: granTotal ? redondear((g.total / granTotal) * 100) : 0,
        acumulada: redondear(porcentajeAcumulado),
        clase: previo < 80 ? 'A' : previo < 95 ? 'B' : 'C',
      };
    });
}

export function rankingProductores(ventas: VentaDetalle[]): FilaProductor[] {
  const grupos = new Map<number, { productor: string; cajas: number; total: number }>();
  for (const v of ventas) {
    const g = grupos.get(v.productorId) ?? { productor: v.productor, cajas: 0, total: 0 };
    g.cajas += v.cajas;
    g.total += v.total;
    grupos.set(v.productorId, g);
  }
  const granTotal = suma([...grupos.values()].map((g) => g.total));
  return [...grupos.entries()]
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([productorId, g]) => ({
      productorId,
      productor: g.productor,
      cajas: g.cajas,
      total: redondear(g.total),
      participacion: granTotal ? redondear((g.total / granTotal) * 100) : 0,
    }));
}

export function distribucionPorPago(ventas: VentaDetalle[]): FilaTipoPago[] {
  const grupos = new Map<string, { transacciones: number; total: number }>();
  for (const v of ventas) {
    const g = grupos.get(v.tipoPago) ?? { transacciones: 0, total: 0 };
    g.transacciones += 1;
    g.total += v.total;
    grupos.set(v.tipoPago, g);
  }
  const granTotal = suma([...grupos.values()].map((g) => g.total));
  return [...grupos.entries()]
    .sort(([, a], [, b]) => b.total - a.total)
    .map(([tipoPago, g]) => ({
      tipoPago,
      transacciones: g.transacciones,
      total: redondear(g.total),
      participacion: granTotal ? redondear((g.total / granTotal) * 100) : 0,
    }));
}

/** Precio promedio por caja según la frescura del lote (1 a 5). */
export function precioPorFrescura(ventas: VentaDetalle[]): FilaFrescura[] {
  const grupos = new Map<number, { cajas: number; total: number }>();
  for (const v of ventas) {
    const g = grupos.get(v.frescura) ?? { cajas: 0, total: 0 };
    g.cajas += v.cajas;
    g.total += v.total;
    grupos.set(v.frescura, g);
  }
  return [...grupos.entries()]
    .sort(([a], [b]) => a - b)
    .map(([frescura, g]) => ({
      frescura,
      cajas: g.cajas,
      precioPromedio: g.cajas ? redondear(g.total / g.cajas) : 0,
    }));
}

/** Ventas cuyo total se aleja más de `umbral` desviaciones estándar de la media (z-score). */
export function ventasAtipicas(ventas: VentaDetalle[], umbral = 2.5, maximo = 20): VentaAtipica[] {
  if (ventas.length < 3) return [];
  const totales = ventas.map((v) => v.total);
  const media = suma(totales) / totales.length;
  const desviacion = desviacionEstandar(totales);
  if (desviacion === 0) return [];
  return ventas
    .map((v) => ({ v, z: (v.total - media) / desviacion }))
    .filter(({ z }) => Math.abs(z) >= umbral)
    .sort((a, b) => Math.abs(b.z) - Math.abs(a.z))
    .slice(0, maximo)
    .map(({ v, z }) => ({
      id: v.id,
      dia: v.dia,
      producto: v.producto,
      total: redondear(v.total),
      zscore: redondear(z),
    }));
}

/** Regresión lineal por mínimos cuadrados sobre el total de cada periodo, con proyección. */
export function calcularTendencia(
  serie: PuntoSerie[],
  agruparPor: Agrupacion,
  periodosProyeccion: number,
): Tendencia | null {
  const n = serie.length;
  if (n < 2) return null;
  const xs = serie.map((_, i) => i);
  const ys = serie.map((p) => p.total);
  const mediaX = suma(xs) / n;
  const mediaY = suma(ys) / n;
  const sxx = suma(xs.map((x) => (x - mediaX) ** 2));
  const sxy = suma(xs.map((x, i) => (x - mediaX) * (ys[i] - mediaY)));
  const syy = suma(ys.map((y) => (y - mediaY) ** 2));
  const pendiente = sxx === 0 ? 0 : sxy / sxx;
  const intercepto = mediaY - pendiente * mediaX;
  const r2 = sxx === 0 || syy === 0 ? 0 : (sxy * sxy) / (sxx * syy);

  const proyeccion: Tendencia['proyeccion'] = [];
  let periodo = serie[n - 1].periodo;
  for (let k = 1; k <= periodosProyeccion; k++) {
    periodo = siguientePeriodo(periodo, agruparPor);
    proyeccion.push({
      periodo,
      total: redondear(Math.max(0, intercepto + pendiente * (n - 1 + k))),
    });
  }

  // "Estable" si el cambio por periodo es menor al 1 % del promedio
  const relativa = mediaY === 0 ? 0 : Math.abs(pendiente) / mediaY;
  return {
    pendiente: redondear(pendiente),
    intercepto: redondear(intercepto),
    r2: redondear(r2, 4),
    direccion: relativa < 0.01 ? 'estable' : pendiente > 0 ? 'alza' : 'baja',
    proyeccion,
  };
}

/** Punto de entrada: todo el análisis de un conjunto de ventas. */
export function calcularAnalitica(ventas: VentaDetalle[], opciones: OpcionesAnalitica): Analitica {
  const serie = construirSerie(ventas, opciones.agruparPor);
  return {
    agruparPor: opciones.agruparPor,
    resumen: resumir(ventas),
    serie,
    porProducto: rankingProductos(ventas),
    porProductor: rankingProductores(ventas),
    porTipoPago: distribucionPorPago(ventas),
    porFrescura: precioPorFrescura(ventas),
    atipicas: ventasAtipicas(ventas),
    tendencia: calcularTendencia(serie, opciones.agruparPor, opciones.periodosProyeccion),
  };
}
