import type { IncomingMessage } from 'node:http';

/** Dirección IP del cliente tal como la ve el servidor (sin el prefijo IPv4-mapeado ::ffff:). */
export function ipDe(req: IncomingMessage): string | null {
  const direccion = req.socket.remoteAddress ?? null;
  return direccion?.startsWith('::ffff:') ? direccion.slice(7) : direccion;
}
