import { Transform, type TransformCallback } from 'node:stream';

// Forma de fila que espera este transform — ya no depende del dominio
interface FilaReporteVenta {
  id: number;
  cliente: string;
  producto: string;
  cantidad: number;
  total: number;
}

export function csvTransform(): Transform {
  let headerEnviado = false;

  return new Transform({
    objectMode: true,
    transform(venta: FilaReporteVenta, _encoding: BufferEncoding, callback: TransformCallback) {
      let salida = '';

      if (!headerEnviado) {
        salida += Object.keys(venta).join(',') + '\n';
        headerEnviado = true;
      }
      salida += Object.values(venta).join(',') + '\n';

      callback(null, Buffer.from(salida, 'utf-8'));
    },
  });
}