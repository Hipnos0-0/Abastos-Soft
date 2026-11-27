import ExcelJS from 'exceljs';
import type { DatosExportacion } from '../../domain/entities/Reportes';

const AZUL = 'FF1F4E79';
const FORMATO_DINERO = '"$"#,##0.00';
const FORMATO_ENTERO = '#,##0';
const FORMATO_TONELADAS = '#,##0.000';
const FORMATO_PORCENTAJE = '0.00"%"';

type Columna = { encabezado: string; clave: string; ancho: number; formato?: string };

function titulo(hoja: ExcelJS.Worksheet, texto: string, columnas: number): void {
  const fila = hoja.addRow([texto]);
  hoja.mergeCells(fila.number, 1, fila.number, Math.max(columnas, 2));
  fila.font = { bold: true, size: 14, color: { argb: AZUL } };
  hoja.addRow([]);
}

function tabla(hoja: ExcelJS.Worksheet, columnas: Columna[], filas: readonly object[]): void {
  const encabezado = hoja.addRow(columnas.map((c) => c.encabezado));
  encabezado.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  encabezado.eachCell((celda) => {
    celda.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    celda.alignment = { horizontal: 'center', vertical: 'middle' };
  });
  for (const f of filas) {
    const registro = f as Record<string, unknown>;
    const fila = hoja.addRow(columnas.map((c) => registro[c.clave]));
    columnas.forEach((c, i) => {
      if (c.formato) fila.getCell(i + 1).numFmt = c.formato;
    });
  }
  columnas.forEach((c, i) => {
    const columna = hoja.getColumn(i + 1);
    columna.width = Math.max(columna.width ?? 0, c.ancho);
  });
  hoja.addRow([]);
}

function claveValor(
  hoja: ExcelJS.Worksheet,
  pares: Array<[string, string | number, string?]>,
): void {
  for (const [etiqueta, valor, formato] of pares) {
    const fila = hoja.addRow([etiqueta, valor]);
    fila.getCell(1).font = { bold: true };
    if (formato) fila.getCell(2).numFmt = formato;
    fila.getCell(2).alignment = { horizontal: 'right' };
  }
  hoja.addRow([]);
}

/** Genera el libro de Excel (.xlsx) y devuelve sus bytes. */
export async function generarExcel(datos: DatosExportacion): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Abastos Soft';
  libro.created = new Date(); // `generadoEn` es un texto legible (es-MX), no una fecha ISO

  // ---- Resumen ----
  const resumen = libro.addWorksheet('Resumen');
  resumen.getColumn(1).width = 34;
  resumen.getColumn(2).width = 28;
  titulo(resumen, datos.titulo, 2);
  claveValor(resumen, [
    ['Generado', datos.generadoEn],
    ...Object.entries(datos.parametros).map(([k, v]): [string, string] => [k, v]),
  ]);
  if (datos.balance) {
    const b = datos.balance;
    titulo(resumen, 'Balance general', 2);
    claveValor(resumen, [
      ['Transacciones de venta', b.ventas.transacciones, FORMATO_ENTERO],
      ['Cajas vendidas', b.ventas.cajas, FORMATO_ENTERO],
      ['Total vendido', b.ventas.total, FORMATO_DINERO],
      ['Ticket promedio', b.ventas.ticketPromedio, FORMATO_DINERO],
      ['Cajas recibidas', b.inventario.cajasRecibidas, FORMATO_ENTERO],
      ['Cajas disponibles', b.inventario.cajasDisponibles, FORMATO_ENTERO],
      ['Toneladas recibidas', b.inventario.toneladasRecibidas, FORMATO_TONELADAS],
      ['Toneladas vendidas', b.inventario.toneladasVendidas, FORMATO_TONELADAS],
      ['Rotación de inventario', b.inventario.rotacionPorcentaje, FORMATO_PORCENTAJE],
      ['Liquidaciones emitidas', b.liquidaciones.cantidad, FORMATO_ENTERO],
      ['Total neto liquidado', b.liquidaciones.totalNeto, FORMATO_DINERO],
    ]);
  }

  // ---- Balance ----
  if (datos.balance) {
    const b = datos.balance;
    const hoja = libro.addWorksheet('Balance');
    titulo(hoja, 'Ventas por tipo de pago', 3);
    tabla(
      hoja,
      [
        { encabezado: 'Tipo de pago', clave: 'tipoPago', ancho: 20 },
        { encabezado: 'Transacciones', clave: 'transacciones', ancho: 16, formato: FORMATO_ENTERO },
        { encabezado: 'Total', clave: 'total', ancho: 18, formato: FORMATO_DINERO },
      ],
      b.ventas.porTipoPago,
    );
    titulo(hoja, 'Entradas por estado', 2);
    tabla(
      hoja,
      [
        { encabezado: 'Estado', clave: 'estado', ancho: 24 },
        { encabezado: 'Entradas', clave: 'entradas', ancho: 14, formato: FORMATO_ENTERO },
      ],
      b.inventario.entradasPorEstado,
    );
    titulo(hoja, 'Liquidaciones a productores', 2);
    claveValor(hoja, [
      ['Total bruto', b.liquidaciones.totalBruto, FORMATO_DINERO],
      ['Comisión', b.liquidaciones.comision, FORMATO_DINERO],
      ['Mermas', b.liquidaciones.mermas, FORMATO_DINERO],
      ['Anticipos', b.liquidaciones.anticipos, FORMATO_DINERO],
      ['Descuentos', b.liquidaciones.descuentos, FORMATO_DINERO],
      ['Total neto', b.liquidaciones.totalNeto, FORMATO_DINERO],
    ]);
  }

  // ---- Balance de bodega ----
  if (datos.balanceBodega) {
    const bb = datos.balanceBodega;
    const hoja = libro.addWorksheet('Balance bodega');
    titulo(hoja, `Rendimiento de la bodega (comisión ${bb.comisionPorcentaje}%)`, 4);
    claveValor(hoja, [
      ['Toneladas recibidas', bb.volumen.toneladasRecibidas, FORMATO_TONELADAS],
      ['Toneladas vendidas', bb.volumen.toneladasVendidas, FORMATO_TONELADAS],
      ['Toneladas disponibles', bb.volumen.toneladasDisponibles, FORMATO_TONELADAS],
      ['Rotación por peso', bb.volumen.rotacionPorcentaje, FORMATO_PORCENTAJE],
      ['Lotes sin peso registrado', bb.volumen.lotesSinPeso, FORMATO_ENTERO],
      ['Venta bruta', bb.resumen.ventaBruta, FORMATO_DINERO],
      ['Comisión neta de la bodega (liquidada)', bb.resumen.comisionNeta, FORMATO_DINERO],
      ['Comisión por liquidar', bb.resumen.comisionPorLiquidar, FORMATO_DINERO],
      ['Ingreso estimado total', bb.resumen.ingresoEstimadoBodega, FORMATO_DINERO],
      ['Mermas liquidadas', bb.resumen.mermaTotal, FORMATO_DINERO],
      ['Margen de merma', bb.resumen.margenMermaPorcentaje, FORMATO_PORCENTAJE],
      ['Neto liquidado a productores', bb.resumen.netoLiquidadoProductores, FORMATO_DINERO],
    ]);
    titulo(hoja, 'Por producto (perecedero)', 9);
    tabla(
      hoja,
      [
        { encabezado: 'Producto', clave: 'producto', ancho: 30 },
        {
          encabezado: 'Ton. recibidas',
          clave: 'toneladasRecibidas',
          ancho: 16,
          formato: FORMATO_TONELADAS,
        },
        {
          encabezado: 'Ton. vendidas',
          clave: 'toneladasVendidas',
          ancho: 16,
          formato: FORMATO_TONELADAS,
        },
        {
          encabezado: 'Cajas vendidas',
          clave: 'cajasVendidas',
          ancho: 16,
          formato: FORMATO_ENTERO,
        },
        { encabezado: 'Venta bruta', clave: 'ventaBruta', ancho: 18, formato: FORMATO_DINERO },
        {
          encabezado: 'Precio promedio',
          clave: 'precioPromedio',
          ancho: 18,
          formato: FORMATO_DINERO,
        },
        {
          encabezado: 'Comisión estimada',
          clave: 'comisionEstimada',
          ancho: 20,
          formato: FORMATO_DINERO,
        },
        { encabezado: 'Merma', clave: 'mermaMonto', ancho: 16, formato: FORMATO_DINERO },
        {
          encabezado: 'Margen de merma',
          clave: 'margenMermaPorcentaje',
          ancho: 18,
          formato: FORMATO_PORCENTAJE,
        },
      ],
      bb.porProducto,
    );
    titulo(hoja, 'Por productor', 9);
    tabla(
      hoja,
      [
        { encabezado: 'Productor', clave: 'productor', ancho: 30 },
        {
          encabezado: 'Ton. recibidas',
          clave: 'toneladasRecibidas',
          ancho: 16,
          formato: FORMATO_TONELADAS,
        },
        {
          encabezado: 'Ton. vendidas',
          clave: 'toneladasVendidas',
          ancho: 16,
          formato: FORMATO_TONELADAS,
        },
        { encabezado: 'Venta bruta', clave: 'ventaBruta', ancho: 18, formato: FORMATO_DINERO },
        {
          encabezado: 'Comisión estimada',
          clave: 'comisionEstimada',
          ancho: 20,
          formato: FORMATO_DINERO,
        },
        {
          encabezado: 'Comisión liquidada',
          clave: 'comisionLiquidada',
          ancho: 20,
          formato: FORMATO_DINERO,
        },
        { encabezado: 'Merma', clave: 'mermaMonto', ancho: 16, formato: FORMATO_DINERO },
        {
          encabezado: 'Margen de merma',
          clave: 'margenMermaPorcentaje',
          ancho: 18,
          formato: FORMATO_PORCENTAJE,
        },
        {
          encabezado: 'Neto liquidado',
          clave: 'netoLiquidado',
          ancho: 18,
          formato: FORMATO_DINERO,
        },
      ],
      bb.porProductor,
    );
  }

  // ---- Analítica ----
  if (datos.analitica) {
    const a = datos.analitica;
    const hoja = libro.addWorksheet('Analítica');
    titulo(hoja, `Estadística de ventas (agrupado por ${a.agruparPor})`, 6);
    claveValor(hoja, [
      ['Transacciones', a.resumen.transacciones, FORMATO_ENTERO],
      ['Total', a.resumen.total, FORMATO_DINERO],
      ['Ticket promedio', a.resumen.ticketPromedio, FORMATO_DINERO],
      ['Mediana', a.resumen.mediana, FORMATO_DINERO],
      ['Desviación estándar', a.resumen.desviacionEstandar, FORMATO_DINERO],
      ['Percentil 90', a.resumen.p90, FORMATO_DINERO],
      ['Percentil 95', a.resumen.p95, FORMATO_DINERO],
    ]);
    titulo(hoja, 'Serie de tiempo', 5);
    tabla(
      hoja,
      [
        { encabezado: 'Periodo', clave: 'periodo', ancho: 18 },
        { encabezado: 'Transacciones', clave: 'transacciones', ancho: 16, formato: FORMATO_ENTERO },
        { encabezado: 'Cajas', clave: 'cajas', ancho: 12, formato: FORMATO_ENTERO },
        { encabezado: 'Total', clave: 'total', ancho: 18, formato: FORMATO_DINERO },
        { encabezado: 'Media móvil (3)', clave: 'mediaMovil', ancho: 18, formato: FORMATO_DINERO },
      ],
      a.serie,
    );
    titulo(hoja, 'Pareto de productos (ABC)', 7);
    tabla(
      hoja,
      [
        { encabezado: 'Producto', clave: 'producto', ancho: 30 },
        { encabezado: 'Cajas', clave: 'cajas', ancho: 12, formato: FORMATO_ENTERO },
        { encabezado: 'Total', clave: 'total', ancho: 18, formato: FORMATO_DINERO },
        {
          encabezado: 'Precio promedio',
          clave: 'precioPromedio',
          ancho: 18,
          formato: FORMATO_DINERO,
        },
        {
          encabezado: 'Participación',
          clave: 'participacion',
          ancho: 16,
          formato: FORMATO_PORCENTAJE,
        },
        { encabezado: 'Acumulada', clave: 'acumulada', ancho: 14, formato: FORMATO_PORCENTAJE },
        { encabezado: 'Clase', clave: 'clase', ancho: 8 },
      ],
      a.porProducto,
    );
    if (a.tendencia) {
      titulo(hoja, `Tendencia: ${a.tendencia.direccion} (R² ${a.tendencia.r2})`, 2);
      tabla(
        hoja,
        [
          { encabezado: 'Periodo proyectado', clave: 'periodo', ancho: 20 },
          { encabezado: 'Total proyectado', clave: 'total', ancho: 20, formato: FORMATO_DINERO },
        ],
        a.tendencia.proyeccion,
      );
    }
  }

  for (const hoja of libro.worksheets) hoja.views = [{ state: 'frozen', ySplit: 1 }];
  const bytes = await libro.xlsx.writeBuffer();
  return Buffer.from(bytes);
}
