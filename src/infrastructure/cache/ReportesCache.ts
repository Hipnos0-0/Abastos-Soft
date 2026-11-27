import { createHash } from 'node:crypto';
import type { IReportesCache } from '../../application/ports/IReportes';
import { RedisClient } from './RedisClient';

/** Recursos cuyas mutaciones invalidan los reportes (comparten las versiones de CrudConCache). */
const ORIGENES = [
  'ventamayoreos',
  'liquidacionproductores',
  'entradaconsignaciones',
  'tarimalotes',
];

/**
 * Cache-Aside para reportes: la clave incluye la versión de cada recurso de origen, así que cuando
 * se registra una venta, una entrada o una liquidación el reporte se recalcula; si no, vence por TTL.
 * Si Redis no está disponible se calcula directamente.
 */
export class ReportesCache implements IReportesCache {
  constructor(private readonly ttlSegundos = 60) {}

  async obtener<T>(nombre: string, parametros: unknown, calcular: () => Promise<T>): Promise<T> {
    type Cliente = NonNullable<Awaited<ReturnType<typeof RedisClient.disponible>>>;
    let redis: Cliente | null;
    let clave = '';
    try {
      redis = await RedisClient.disponible();
    } catch {
      redis = null; // sin Redis se calcula directamente
    }

    if (redis) {
      try {
        const versiones = await redis.mget(ORIGENES.map((o) => `cache:${o}:ver`));
        const huella = createHash('sha1')
          .update(JSON.stringify(parametros))
          .digest('hex')
          .slice(0, 16);
        clave = `cache:reportes:${nombre}:${versiones.map((v) => v ?? '0').join('.')}:${huella}`;
        const guardado = await redis.get(clave);
        if (guardado) return JSON.parse(guardado) as T;
      } catch {
        redis = null;
      }
    }

    const resultado = await calcular(); // los errores del cálculo sí se propagan
    if (redis) {
      try {
        await redis.set(clave, JSON.stringify(resultado), 'EX', this.ttlSegundos);
      } catch {
        /* la caché es opcional */
      }
    }
    return resultado;
  }
}
