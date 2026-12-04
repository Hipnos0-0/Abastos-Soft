import type { IncomingMessage, ServerResponse } from 'node:http';
import { AppError } from '../../application/errors';

const LIMITE_BYTES = 1_000_000;

export function enviarJson(res: ServerResponse, status: number, cuerpo: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(cuerpo));
}

export async function leerJson(req: IncomingMessage): Promise<unknown> {
  // Si el cliente ya declara un cuerpo demasiado grande, se rechaza sin leerlo (413)
  if (Number(req.headers['content-length'] ?? 0) > LIMITE_BYTES) {
    throw new AppError(413, 'Cuerpo demasiado grande');
  }
  const partes: Buffer[] = [];
  let total = 0;
  for await (const parte of req) {
    const buf = Buffer.isBuffer(parte) ? parte : Buffer.from(String(parte));
    total += buf.length;
    if (total > LIMITE_BYTES) throw new AppError(413, 'Cuerpo demasiado grande');
    partes.push(buf);
  }
  const texto = Buffer.concat(partes).toString('utf8').trim();
  if (texto === '') return {};
  try {
    return JSON.parse(texto);
  } catch {
    throw new AppError(400, 'El cuerpo no es un JSON válido');
  }
}
