import type { IncomingMessage, ServerResponse } from 'node:http';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseBody } from '../utils/parseBody';
import type { Venta, NuevaVentaInput, ActualizarVentaInput } from '../types/venta.types';


let ventas: Venta[] = [
  { id: 1, cliente: 'Frutas El Sol', producto: 'Caja de jitomate', cantidad: 20, total: 1200 },
];

export function listarVentas(_req: IncomingMessage, res: ServerResponse): void {
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(ventas));
}

export function obtenerVenta(_req: IncomingMessage, res: ServerResponse, id: string): void {
  const venta = ventas.find((v) => v.id === Number(id));
  if (!venta) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(venta));
}

export async function crearVenta(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody<NuevaVentaInput>(_req);

  if (!body.cliente || !body.producto || !body.cantidad) {
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Faltan campos: cliente, producto, cantidad' }));
    return;
  }

  const nuevaVenta: Venta = {
    id: ventas.length + 1,
    cliente: body.cliente,
    producto: body.producto,
    cantidad: body.cantidad,
    total: body.cantidad * (body.precioUnitario ?? 0),
  };
  ventas.push(nuevaVenta);

  res.writeHead(201, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(nuevaVenta));
}

export async function actualizarVenta(_req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const venta = ventas.find((v) => v.id === Number(id));
  if (!venta) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  const body = await parseBody<ActualizarVentaInput>(_req);
  Object.assign(venta, body);

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(venta));
}

export function eliminarVenta(_req: IncomingMessage, res: ServerResponse, id: string): void {
  const index = ventas.findIndex((v) => v.id === Number(id));
  if (index === -1) {
    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Venta no encontrada' }));
    return;
  }
  ventas.splice(index, 1);
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ mensaje: 'Venta eliminada' }));
}

// Fila cruda tal como sale del parser de CSV (todo string, sin validar aún)
interface FilaCsvVenta {
  cliente?: string;
  producto?: string;
  cantidad?: string;
  precioUnitario?: string;
}

function parseCsvLineTransform(): Transform {
  let buffer = '';
  let encabezados: string[] | null = null;

  return new Transform({
    objectMode: true,
    transform(chunk: Buffer, _encoding: BufferEncoding, callback: TransformCallback) {
      buffer += chunk.toString('utf-8');
      const lineas = buffer.split('\n');
      buffer = lineas.pop() ?? '';

      for (const linea of lineas) {
        if (!linea.trim()) continue;
        const valores = linea.split(',');
        if (!encabezados) {
          encabezados = valores.map((h) => h.trim());
          continue;
        }
        const objeto: FilaCsvVenta = {};
        encabezados.forEach((h, i) => {
          (objeto as Record<string, string>)[h] = valores[i]?.trim() ?? '';
        });
        this.push(objeto);
      }
      callback();
    },
    flush(callback: TransformCallback) {
      if (buffer.trim() && encabezados) {
        const valores = buffer.split(',');
        const objeto: FilaCsvVenta = {};
        encabezados.forEach((h, i) => {
          (objeto as Record<string, string>)[h] = valores[i]?.trim() ?? '';
        });
        this.push(objeto);
      }
      callback();
    },
  });
}

export async function importarVentasCsv(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const nuevasVentas: FilaCsvVenta[] = [];

const acumulador = new Transform({
  objectMode: true,
  transform(objeto: FilaCsvVenta, _encoding: BufferEncoding, callback: TransformCallback) {
    nuevasVentas.push(objeto);
    callback();
  },
});

  try {
    await pipeline(req, parseCsvLineTransform(), acumulador);

    nuevasVentas.forEach((v) => {
      ventas.push({
        id: ventas.length + 1,
        cliente: v.cliente ?? '',
        producto: v.producto ?? '',
        cantidad: Number(v.cantidad ?? 0),
        total: Number(v.cantidad ?? 0) * Number(v.precioUnitario ?? 0),
      });
    });

    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mensaje: `${nuevasVentas.length} ventas importadas` }));
  } catch (err) {
    console.error('Error importando CSV:', (err as Error).message);
    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'CSV inválido' }));
  }
}