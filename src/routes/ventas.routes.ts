import type { IncomingMessage, ServerResponse } from 'node:http';
import { Transform, type TransformCallback } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseBody } from '../utils/parseBody';
import {
  crearVentaUseCase,
  listarVentasUseCase,
  actualizarVentaUseCase,
  eliminarVentaUseCase,
  ventaRepository,
} from '../composition';

interface NuevaVentaInput {
  clienteId: number;
  producto: string;
  cantidad: number;
  precioUnitario: number;
}

function enviarError(res: ServerResponse, codigo: number, mensaje: string): void {
  res.writeHead(codigo, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: mensaje }));
}

export async function listarVentas(_req: IncomingMessage, res: ServerResponse): Promise<void> {
  const ventas = await listarVentasUseCase.ejecutar();
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(ventas.map((v) => v.toJSON())));
}

export async function obtenerVenta(_req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const venta = await ventaRepository.buscarPorId(Number(id));
  if (!venta) return enviarError(res, 404, 'Venta no encontrada');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(venta.toJSON()));
}

export async function crearVenta(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody<NuevaVentaInput>(req);

  if (!body.clienteId || !body.producto || !body.cantidad) {
    return enviarError(res, 400, 'Faltan campos: clienteId, producto, cantidad');
  }

  try {
    const venta = await crearVentaUseCase.ejecutar({
      clienteId: body.clienteId,
      producto: body.producto,
      cantidad: body.cantidad,
      precioUnitario: body.precioUnitario ?? 0,
    });
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(venta.toJSON()));
  } catch (err) {
    enviarError(res, 400, (err as Error).message);
  }
}

export async function actualizarVenta(req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const body = await parseBody<Partial<NuevaVentaInput>>(req);
  try {
    const venta = await actualizarVentaUseCase.ejecutar(Number(id), body);
    if (!venta) return enviarError(res, 404, 'Venta no encontrada');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(venta.toJSON()));
  } catch (err) {
    enviarError(res, 400, (err as Error).message);
  }
}

export async function eliminarVenta(_req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const eliminada = await eliminarVentaUseCase.ejecutar(Number(id));
  if (!eliminada) return enviarError(res, 404, 'Venta no encontrada');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ mensaje: 'Venta eliminada' }));
}


interface FilaCsvVenta {
  clienteId?: string;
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
  const filas: FilaCsvVenta[] = [];

  const acumulador = new Transform({
    objectMode: true,
    transform(objeto: FilaCsvVenta, _encoding: BufferEncoding, callback: TransformCallback) {
      filas.push(objeto);
      callback();
    },
  });

  try {
    await pipeline(req, parseCsvLineTransform(), acumulador);

let importadas = 0;
for (const fila of filas) {
  try {
    await crearVentaUseCase.ejecutar({
      clienteId: Number(fila.clienteId ?? 0),
      producto: fila.producto ?? '',
      cantidad: Number(fila.cantidad ?? 0),
      precioUnitario: Number(fila.precioUnitario ?? 0),
    });
    importadas++;
  } catch {
    // fila inválida (cliente inexistente, crédito insuficiente, o viola alguna regla de la entidad) se ignora y se sigue con las demás
  }
}

    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ mensaje: `${importadas} de ${filas.length} ventas importadas` }));
  } catch (err) {
    enviarError(res, 400, `CSV inválido: ${(err as Error).message}`);
  }
}