import {
  calcularAnalitica,
  calcularTendencia,
  construirSerie,
  desviacionEstandar,
  inicioDeSemana,
  percentil,
  rankingProductos,
  siguientePeriodo,
  ventasAtipicas,
} from '../../src/domain/reportes/analitica';
import type { VentaDetalle } from '../../src/domain/entities/Reportes';

let contador = 0;
function venta(parcial: Partial<VentaDetalle> = {}): VentaDetalle {
  contador += 1;
  return {
    id: contador,
    dia: '2026-11-02',
    cajas: 1,
    precioUnitario: 100,
    total: 100,
    tipoPago: 'contado',
    productoId: 1,
    producto: 'Tomate',
    productorId: 1,
    productor: 'Productor 1',
    frescura: 3,
    ...parcial,
  };
}

describe('estadística de reportes (funciones puras)', () => {
  describe('percentil y desviación estándar', () => {
    it('interpola linealmente entre valores ordenados', () => {
      expect(percentil([10, 20, 30, 40], 50)).toBe(25);
      expect(percentil([10, 20, 30, 40], 0)).toBe(10);
      expect(percentil([10, 20, 30, 40], 100)).toBe(40);
      expect(percentil([5], 90)).toBe(5);
      expect(percentil([], 90)).toBe(0);
    });

    it('calcula la desviación estándar muestral', () => {
      expect(desviacionEstandar([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(2.138, 3);
      expect(desviacionEstandar([7])).toBe(0);
    });
  });

  describe('periodos', () => {
    it('ubica el lunes de cada semana', () => {
      expect(inicioDeSemana('2026-11-22')).toBe('2026-11-16'); // domingo
      expect(inicioDeSemana('2026-11-16')).toBe('2026-11-16'); // lunes
      expect(inicioDeSemana('2026-11-18')).toBe('2026-11-16'); // miércoles
    });

    it('calcula el periodo siguiente, incluso al cambiar de mes o de año', () => {
      expect(siguientePeriodo('2026-11-30', 'dia')).toBe('2026-12-01');
      expect(siguientePeriodo('2026-11-16', 'semana')).toBe('2026-11-23');
      expect(siguientePeriodo('2026-12', 'mes')).toBe('2027-01');
      expect(siguientePeriodo('2026-01', 'mes')).toBe('2026-02');
    });
  });

  describe('serie de tiempo', () => {
    const ventas = [
      venta({ dia: '2026-11-01', total: 100 }),
      venta({ dia: '2026-11-01', total: 50, cajas: 2 }),
      venta({ dia: '2026-11-03', total: 300 }),
      venta({ dia: '2026-11-04', total: 200 }),
      venta({ dia: '2026-12-02', total: 400 }),
    ];

    it('agrupa por día con media móvil de 3 periodos', () => {
      const serie = construirSerie(ventas, 'dia');
      expect(serie.map((p) => p.periodo)).toEqual([
        '2026-11-01',
        '2026-11-03',
        '2026-11-04',
        '2026-12-02',
      ]);
      expect(serie[0]).toMatchObject({ transacciones: 2, cajas: 3, total: 150, mediaMovil: 150 });
      expect(serie[1].mediaMovil).toBe(225); // (150 + 300) / 2
      expect(serie[2].mediaMovil).toBe(216.67); // (150 + 300 + 200) / 3
      expect(serie[3].mediaMovil).toBe(300); // (300 + 200 + 400) / 3
    });

    it('agrupa por mes', () => {
      const serie = construirSerie(ventas, 'mes');
      expect(serie).toHaveLength(2);
      expect(serie[0]).toMatchObject({ periodo: '2026-11', total: 650 });
      expect(serie[1]).toMatchObject({ periodo: '2026-12', total: 400 });
    });

    it('agrupa por semana (lunes) y ordena cronológicamente', () => {
      const serie = construirSerie(
        [
          venta({ dia: '2026-11-08', total: 10 }), // domingo de la semana del 2
          venta({ dia: '2026-11-02', total: 20 }), // lunes
          venta({ dia: '2026-11-09', total: 30 }), // lunes siguiente
        ],
        'semana',
      );
      expect(serie.map((p) => [p.periodo, p.total])).toEqual([
        ['2026-11-02', 30],
        ['2026-11-09', 30],
      ]);
    });
  });

  describe('Pareto de productos (ABC)', () => {
    it('clasifica por participación acumulada', () => {
      const ventas = [
        venta({ productoId: 1, producto: 'Tomate', total: 800, cajas: 8 }),
        venta({ productoId: 2, producto: 'Cebolla', total: 150, cajas: 3 }),
        venta({ productoId: 3, producto: 'Chile', total: 50, cajas: 1 }),
      ];
      const ranking = rankingProductos(ventas);
      expect(ranking.map((f) => f.producto)).toEqual(['Tomate', 'Cebolla', 'Chile']);
      expect(ranking.map((f) => f.clase)).toEqual(['A', 'B', 'C']);
      expect(ranking[0]).toMatchObject({ participacion: 80, acumulada: 80, precioPromedio: 100 });
      expect(ranking[2].acumulada).toBe(100);
    });

    it('un único producto es clase A', () => {
      expect(rankingProductos([venta()]).map((f) => f.clase)).toEqual(['A']);
    });
  });

  describe('ventas atípicas (z-score)', () => {
    it('detecta una venta muy superior al resto', () => {
      const normales = Array.from({ length: 30 }, (_, i) => venta({ total: 100 + (i % 5) }));
      const grande = venta({ total: 5000, producto: 'Aguacate' });
      const atipicas = ventasAtipicas([...normales, grande]);
      expect(atipicas).toHaveLength(1);
      expect(atipicas[0]).toMatchObject({ id: grande.id, producto: 'Aguacate' });
      expect(atipicas[0].zscore).toBeGreaterThan(2.5);
    });

    it('no marca nada si todos los valores son iguales o hay pocos datos', () => {
      expect(ventasAtipicas(Array.from({ length: 10 }, () => venta()))).toEqual([]);
      expect(ventasAtipicas([venta(), venta()])).toEqual([]);
    });
  });

  describe('tendencia lineal y proyección', () => {
    const serie = (totales: number[]) =>
      construirSerie(
        totales.map((total, i) =>
          venta({ dia: `2026-11-${String(i + 1).padStart(2, '0')}`, total }),
        ),
        'dia',
      );

    it('ajusta una recta perfecta y proyecta los siguientes periodos', () => {
      const t = calcularTendencia(serie([100, 200, 300, 400]), 'dia', 2);
      expect(t).not.toBeNull();
      expect(t).toMatchObject({ pendiente: 100, intercepto: 100, r2: 1, direccion: 'alza' });
      expect(t?.proyeccion).toEqual([
        { periodo: '2026-11-05', total: 500 },
        { periodo: '2026-11-06', total: 600 },
      ]);
    });

    it('reconoce una tendencia a la baja sin proyectar totales negativos', () => {
      const t = calcularTendencia(serie([300, 200, 100]), 'dia', 5);
      expect(t?.direccion).toBe('baja');
      expect(t?.proyeccion.every((p) => p.total >= 0)).toBe(true);
    });

    it('marca como estable una serie plana y no calcula con un solo periodo', () => {
      expect(calcularTendencia(serie([100, 100, 100]), 'dia', 0)?.direccion).toBe('estable');
      expect(calcularTendencia(serie([100]), 'dia', 3)).toBeNull();
    });
  });

  describe('calcularAnalitica', () => {
    it('resume un conjunto de ventas', () => {
      const ventas = [
        venta({ total: 100, cajas: 1, tipoPago: 'contado', frescura: 5 }),
        venta({
          total: 300,
          cajas: 3,
          tipoPago: 'credito',
          frescura: 3,
          productoId: 2,
          producto: 'Cebolla',
        }),
        venta({ total: 200, cajas: 2, tipoPago: 'contado', frescura: 5 }),
      ];
      const a = calcularAnalitica(ventas, { agruparPor: 'dia', periodosProyeccion: 0 });
      expect(a.resumen).toMatchObject({
        transacciones: 3,
        cajas: 6,
        total: 600,
        ticketPromedio: 200,
        mediana: 200,
        minimo: 100,
        maximo: 300,
      });
      expect(a.porTipoPago).toEqual([
        { tipoPago: 'contado', transacciones: 2, total: 300, participacion: 50 },
        { tipoPago: 'credito', transacciones: 1, total: 300, participacion: 50 },
      ]);
      expect(a.porFrescura).toEqual([
        { frescura: 3, cajas: 3, precioPromedio: 100 },
        { frescura: 5, cajas: 3, precioPromedio: 100 },
      ]);
      expect(a.tendencia).toBeNull(); // un solo día
    });

    it('con cero ventas devuelve estructuras vacías sin dividir entre cero', () => {
      const a = calcularAnalitica([], { agruparPor: 'mes', periodosProyeccion: 3 });
      expect(a.resumen).toMatchObject({
        transacciones: 0,
        total: 0,
        ticketPromedio: 0,
        mediana: 0,
      });
      expect(a.serie).toEqual([]);
      expect(a.porProducto).toEqual([]);
      expect(a.tendencia).toBeNull();
    });
  });
});
