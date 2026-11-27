import PDFDocument from 'pdfkit';
import type { DatosExportacion } from '../../domain/entities/Reportes';

const AZUL = '#1F4E79';
const GRIS = '#555555';
const MARGEN = 40;

const dinero = (n: number): string =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const entero = (n: number): string => n.toLocaleString('en-US');
const ton = (n: number): string =>
  n.toLocaleString('en-US', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

type ColumnaPdf = { titulo: string; ancho: number; derecha?: boolean };

/** Genera el PDF del reporte y devuelve sus bytes. */
export function generarPdf(datos: DatosExportacion): Promise<Buffer> {
  return new Promise((resolver, rechazar) => {
    const doc = new PDFDocument({ size: 'LETTER', margin: MARGEN, bufferPages: true });
    const partes: Buffer[] = [];
    doc.on('data', (p: Buffer) => partes.push(p));
    doc.on('end', () => resolver(Buffer.concat(partes)));
    doc.on('error', rechazar);

    const ancho = doc.page.width - MARGEN * 2;
    const limiteY = (): number => doc.page.height - MARGEN - 20;

    const seccion = (texto: string): void => {
      if (doc.y > limiteY() - 60) doc.addPage();
      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).fillColor(AZUL);
      doc.text(texto, MARGEN, doc.y, { width: ancho }); // x explícito: las tablas dejan el cursor a la derecha
      doc
        .moveTo(MARGEN, doc.y + 2)
        .lineTo(MARGEN + ancho, doc.y + 2)
        .strokeColor(AZUL)
        .stroke();
      doc.moveDown(0.5).fillColor('black');
    };

    const pares = (filas: Array<[string, string]>): void => {
      for (const [etiqueta, valor] of filas) {
        if (doc.y > limiteY()) doc.addPage();
        const y = doc.y;
        doc
          .font('Helvetica-Bold')
          .fontSize(9)
          .fillColor('black')
          .text(etiqueta, MARGEN, y, { width: 230 });
        doc.font('Helvetica').text(valor, MARGEN + 240, y, { width: ancho - 240 });
      }
    };

    const tabla = (columnas: ColumnaPdf[], filas: string[][]): void => {
      const dibujarEncabezado = (): void => {
        const y = doc.y;
        doc.rect(MARGEN, y - 2, ancho, 16).fill(AZUL);
        let x = MARGEN;
        doc.font('Helvetica-Bold').fontSize(8).fillColor('white');
        for (const c of columnas) {
          doc.text(c.titulo, x + 3, y + 1, {
            width: c.ancho - 6,
            align: c.derecha ? 'right' : 'left',
          });
          x += c.ancho;
        }
        doc.fillColor('black');
        doc.y = y + 16;
      };
      dibujarEncabezado();
      filas.forEach((fila, i) => {
        if (doc.y > limiteY()) {
          doc.addPage();
          dibujarEncabezado();
        }
        const y = doc.y;
        if (i % 2 === 1)
          doc
            .rect(MARGEN, y - 1, ancho, 13)
            .fill('#F2F6FA')
            .fillColor('black');
        let x = MARGEN;
        doc.font('Helvetica').fontSize(8);
        columnas.forEach((c, j) => {
          doc.text(fila[j] ?? '', x + 3, y + 1, {
            width: c.ancho - 6,
            align: c.derecha ? 'right' : 'left',
            lineBreak: false,
            ellipsis: true,
          });
          x += c.ancho;
        });
        doc.y = y + 13;
      });
      doc.moveDown(0.3);
    };

    // ---- Encabezado ----
    doc.font('Helvetica-Bold').fontSize(18).fillColor(AZUL).text(datos.titulo);
    doc.font('Helvetica').fontSize(9).fillColor(GRIS).text(`Generado: ${datos.generadoEn}`);
    for (const [k, v] of Object.entries(datos.parametros)) doc.text(`${k}: ${v}`);
    doc.fillColor('black');

    // ---- Balance ----
    if (datos.balance) {
      const b = datos.balance;
      seccion('Balance general');
      pares([
        ['Transacciones de venta', entero(b.ventas.transacciones)],
        ['Cajas vendidas', entero(b.ventas.cajas)],
        ['Total vendido', dinero(b.ventas.total)],
        ['Ticket promedio', dinero(b.ventas.ticketPromedio)],
        [
          'Cajas recibidas / disponibles',
          `${entero(b.inventario.cajasRecibidas)} / ${entero(b.inventario.cajasDisponibles)}`,
        ],
        [
          'Toneladas recibidas / vendidas',
          `${ton(b.inventario.toneladasRecibidas)} / ${ton(b.inventario.toneladasVendidas)}`,
        ],
        ['Rotación de inventario', `${b.inventario.rotacionPorcentaje.toFixed(2)}%`],
        ['Liquidaciones emitidas', entero(b.liquidaciones.cantidad)],
        ['Comisión liquidada', dinero(b.liquidaciones.comision)],
        ['Total neto liquidado', dinero(b.liquidaciones.totalNeto)],
      ]);
      seccion('Ventas por tipo de pago');
      tabla(
        [
          { titulo: 'Tipo de pago', ancho: 200 },
          { titulo: 'Transacciones', ancho: 150, derecha: true },
          { titulo: 'Total', ancho: ancho - 350, derecha: true },
        ],
        b.ventas.porTipoPago.map((f) => [f.tipoPago, entero(f.transacciones), dinero(f.total)]),
      );
    }

    // ---- Balance de bodega ----
    if (datos.balanceBodega) {
      const bb = datos.balanceBodega;
      seccion(`Rendimiento de la bodega (comisión ${bb.comisionPorcentaje}%)`);
      pares([
        [
          'Toneladas recibidas / vendidas',
          `${ton(bb.volumen.toneladasRecibidas)} / ${ton(bb.volumen.toneladasVendidas)}`,
        ],
        [
          'Toneladas disponibles (rotación)',
          `${ton(bb.volumen.toneladasDisponibles)} (${bb.volumen.rotacionPorcentaje.toFixed(2)}% vendido)`,
        ],
        ['Lotes sin peso registrado', entero(bb.volumen.lotesSinPeso)],
        ['Venta bruta', dinero(bb.resumen.ventaBruta)],
        ['Comisión neta de la bodega (liquidada)', dinero(bb.resumen.comisionNeta)],
        ['Comisión por liquidar', dinero(bb.resumen.comisionPorLiquidar)],
        [
          'Mermas liquidadas / margen',
          `${dinero(bb.resumen.mermaTotal)} / ${bb.resumen.margenMermaPorcentaje.toFixed(2)}%`,
        ],
        ['Neto liquidado a productores', dinero(bb.resumen.netoLiquidadoProductores)],
      ]);
      seccion('Por producto (perecedero)');
      tabla(
        [
          { titulo: 'Producto', ancho: 120 },
          { titulo: 'Ton. recib.', ancho: 62, derecha: true },
          { titulo: 'Ton. vend.', ancho: 62, derecha: true },
          { titulo: 'Venta bruta', ancho: 90, derecha: true },
          { titulo: 'Comisión est.', ancho: 85, derecha: true },
          { titulo: 'Merma', ancho: 70, derecha: true },
          { titulo: 'Margen', ancho: ancho - 489, derecha: true },
        ],
        bb.porProducto
          .slice(0, 40)
          .map((f) => [
            f.producto,
            ton(f.toneladasRecibidas),
            ton(f.toneladasVendidas),
            dinero(f.ventaBruta),
            dinero(f.comisionEstimada),
            dinero(f.mermaMonto),
            `${f.margenMermaPorcentaje.toFixed(2)}%`,
          ]),
      );
      seccion('Por productor');
      tabla(
        [
          { titulo: 'Productor', ancho: 100 },
          { titulo: 'Ton. vend.', ancho: 55, derecha: true },
          { titulo: 'Venta bruta', ancho: 85, derecha: true },
          { titulo: 'Comisión est.', ancho: 80, derecha: true },
          { titulo: 'Merma', ancho: 65, derecha: true },
          { titulo: 'Margen', ancho: 50, derecha: true },
          { titulo: 'Neto liquidado', ancho: ancho - 435, derecha: true },
        ],
        bb.porProductor
          .slice(0, 40)
          .map((f) => [
            f.productor,
            ton(f.toneladasVendidas),
            dinero(f.ventaBruta),
            dinero(f.comisionEstimada),
            dinero(f.mermaMonto),
            `${f.margenMermaPorcentaje.toFixed(2)}%`,
            dinero(f.netoLiquidado),
          ]),
      );
    }

    // ---- Analítica ----
    if (datos.analitica) {
      const a = datos.analitica;
      seccion(`Estadística de ventas (agrupado por ${a.agruparPor})`);
      pares([
        [
          'Ticket promedio / mediana',
          `${dinero(a.resumen.ticketPromedio)} / ${dinero(a.resumen.mediana)}`,
        ],
        ['Desviación estándar', dinero(a.resumen.desviacionEstandar)],
        ['Percentiles 90 / 95', `${dinero(a.resumen.p90)} / ${dinero(a.resumen.p95)}`],
        ['Mínimo / máximo', `${dinero(a.resumen.minimo)} / ${dinero(a.resumen.maximo)}`],
        ['Ventas atípicas detectadas', entero(a.atipicas.length)],
        ...(a.tendencia
          ? ([
              [
                'Tendencia',
                `${a.tendencia.direccion} (R² ${a.tendencia.r2}, ${dinero(a.tendencia.pendiente)} por periodo)`,
              ],
            ] as Array<[string, string]>)
          : []),
      ]);
      seccion('Pareto de productos (ABC)');
      tabla(
        [
          { titulo: 'Producto', ancho: 170 },
          { titulo: 'Cajas', ancho: 60, derecha: true },
          { titulo: 'Total', ancho: 100, derecha: true },
          { titulo: 'Particip.', ancho: 70, derecha: true },
          { titulo: 'Acum.', ancho: 70, derecha: true },
          { titulo: 'Clase', ancho: ancho - 470, derecha: true },
        ],
        a.porProducto
          .slice(0, 40)
          .map((f) => [
            f.producto,
            entero(f.cajas),
            dinero(f.total),
            `${f.participacion.toFixed(2)}%`,
            `${f.acumulada.toFixed(2)}%`,
            f.clase,
          ]),
      );
      seccion('Serie de tiempo (últimos periodos)');
      tabla(
        [
          { titulo: 'Periodo', ancho: 120 },
          { titulo: 'Transacciones', ancho: 110, derecha: true },
          { titulo: 'Total', ancho: 140, derecha: true },
          { titulo: 'Media móvil', ancho: ancho - 370, derecha: true },
        ],
        a.serie
          .slice(-30)
          .map((f) => [f.periodo, entero(f.transacciones), dinero(f.total), dinero(f.mediaMovil)]),
      );
    }

    // ---- Pie de página con numeración ----
    const rango = doc.bufferedPageRange();
    for (let i = rango.start; i < rango.start + rango.count; i++) {
      doc.switchToPage(i);
      // Sin margen inferior: escribir dentro del margen haría que PDFKit agregara una página nueva
      doc.page.margins.bottom = 0;
      doc.font('Helvetica').fontSize(8).fillColor(GRIS);
      doc.text(`Abastos Soft · Página ${i + 1} de ${rango.count}`, MARGEN, doc.page.height - 30, {
        width: ancho,
        align: 'center',
        lineBreak: false,
      });
    }
    doc.end();
  });
}
