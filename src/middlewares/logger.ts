import type { IncomingMessage, ServerResponse } from 'node:http';

export function logger(req: IncomingMessage, res: ServerResponse): void {
  const inicio = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - inicio) / 1e6;
    console.log(
      JSON.stringify({
        nivel: 'info',
        ts: new Date().toISOString(),
        pid: process.pid,
        metodo: req.method,
        ruta: req.url,
        estado: res.statusCode,
        ms: Math.round(ms * 10) / 10,
      }),
    );
  });
}
