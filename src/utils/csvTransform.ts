import { Transform, type TransformCallback } from 'node:stream';
import type { Venta } from '../types/venta.types';

export function csvTransform(): Transform {
  let headerEnviado = false;

  return new Transform({
    objectMode: true,
    transform(venta: Venta, _encoding: BufferEncoding, callback: TransformCallback) {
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