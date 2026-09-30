import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { csvTransform } from '../utils/csvTransform';

interface FilaReporteVenta {
  id: number;
  cliente: string;
  producto: string;
  cantidad: number;
  total: number;
}

function* generarVentasSimuladas(cantidad: number): Generator<FilaReporteVenta> {
  const productos = ['Caja de jitomate', 'Caja de cebolla', 'Arpía de cebolla', 'Caja de papa', 'Caja de limón'];
  const clientes = ['Frutas El Sol', 'Verduras La Central', 'Abarrotes Don Beto', 'Mercado Iztapalapa'];
  for (let i = 1; i <= cantidad; i++) {
    yield {
      id: i,
      cliente: clientes[i % clientes.length],
      producto: productos[i % productos.length],
      cantidad: (i % 50) + 1,
      total: ((i % 50) + 1) * 120,
    };
  }
}

export async function exportarVentasCsv(_req: unknown, res: ServerResponse): Promise<void> {
  res.writeHead(200, {
    'Content-Type': 'text/csv',
    'Content-Disposition': 'attachment; filename="reporte-ventas.csv"',
  });

  const origen = Readable.from(generarVentasSimuladas(100000));

  try {
    await pipeline(origen, csvTransform(), res);
    console.log('Reporte CSV generado y enviado completo.');
  } catch (err) {
    console.error('Error en el pipeline de streams:', (err as Error).message);
    if (!res.headersSent) res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Error generando el reporte' }));
  }
}