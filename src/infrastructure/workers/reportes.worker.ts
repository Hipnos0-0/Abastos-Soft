import { parentPort, threadId } from 'node:worker_threads';
import { calcularAnalitica } from '../../domain/reportes/analitica';
import type { TareaPesada } from '../../application/ports/IProcesadorPesado';

/**
 * Código que corre dentro de cada Worker Thread de reportes. Recibe una tarea, la calcula
 * (estadística, Excel o PDF) y devuelve el resultado al hilo principal.
 */
const puerto = parentPort;
if (!puerto) throw new Error('reportes.worker solo puede ejecutarse como Worker Thread');

/*
 * Carga diferida: un hilo que solo hace estadística no necesita cargar exceljs ni pdfkit.
 * Se usa require (y no import) a propósito, para que el módulo se cargue la primera vez que se pide.
 */
/* eslint-disable @typescript-eslint/no-require-imports */
const cargarExcel = (): typeof import('../reportes/generarExcel') =>
  require('../reportes/generarExcel');
const cargarPdf = (): typeof import('../reportes/generarPdf') => require('../reportes/generarPdf');
/* eslint-enable @typescript-eslint/no-require-imports */

/** Copia los bytes a un ArrayBuffer propio para poder transferirlo sin copiarlo de nuevo. */
function aBytes(buffer: Buffer): Uint8Array {
  return Uint8Array.from(buffer);
}

async function procesar(
  tarea: TareaPesada,
): Promise<{ resultado: unknown; transferibles: ArrayBuffer[] }> {
  switch (tarea.tipo) {
    case 'analitica':
      return { resultado: calcularAnalitica(tarea.ventas, tarea.opciones), transferibles: [] };
    case 'excel': {
      const { generarExcel } = cargarExcel();
      const bytes = aBytes(await generarExcel(tarea.datos));
      return { resultado: bytes, transferibles: [bytes.buffer as ArrayBuffer] };
    }
    case 'pdf': {
      const { generarPdf } = cargarPdf();
      const bytes = aBytes(await generarPdf(tarea.datos));
      return { resultado: bytes, transferibles: [bytes.buffer as ArrayBuffer] };
    }
  }
}

puerto.on('message', (mensaje: { tarea: TareaPesada }) => {
  const inicio = performance.now();
  procesar(mensaje.tarea)
    .then(({ resultado, transferibles }) => {
      puerto.postMessage(
        { ok: true, resultado, hilo: threadId, ms: Math.round(performance.now() - inicio) },
        transferibles,
      );
    })
    .catch((error: unknown) => {
      puerto.postMessage({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        hilo: threadId,
        ms: Math.round(performance.now() - inicio),
      });
    });
});
