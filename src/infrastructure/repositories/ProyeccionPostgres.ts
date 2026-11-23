import type {
  FiltroProyeccion,
  IProyeccion,
  Paginacion,
  Resultado,
} from '../../application/ports/ITrazabilidad';
import type { ProyeccionEntrada } from '../../domain/entities/Trazabilidad';
import { PostgresClient } from '../database/PostgresClient';

/** Calcula la fila de proyección de una o de todas las entradas a partir del modelo de escritura. */
const CALCULO = `
  SELECT e.id, e.productor_id, p.nombre, e.estado, e.fecha,
         COALESCE(l.total_lotes, 0)::int,
         COALESCE(l.total_cajas, 0)::int,
         COALESCE(v.cajas_vendidas, 0)::int,
         (COALESCE(l.total_cajas, 0) - COALESCE(v.cajas_vendidas, 0))::int,
         COALESCE(v.total_vendido, 0),
         NOW()
    FROM entradas_consignacion e
    JOIN productores p ON p.id = e.productor_id
    LEFT JOIN LATERAL (
      SELECT count(*) AS total_lotes, COALESCE(sum(cantidad_cajas), 0) AS total_cajas
        FROM lotes WHERE entrada_id = e.id AND eliminado_en IS NULL) l ON TRUE
    LEFT JOIN LATERAL (
      SELECT COALESCE(sum(vt.cantidad_cajas), 0) AS cajas_vendidas,
             COALESCE(sum(vt.total), 0) AS total_vendido
        FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
       WHERE lt.entrada_id = e.id AND vt.eliminado_en IS NULL) v ON TRUE`;

const upsert = (filtro: string): string => `
  INSERT INTO proyeccion_entradas
    (entrada_id, productor_id, productor_nombre, estado, fecha, total_lotes, total_cajas,
     cajas_vendidas, cajas_disponibles, total_vendido, actualizado_en)
  ${CALCULO}
   WHERE e.eliminado_en IS NULL ${filtro}
  ON CONFLICT (entrada_id) DO UPDATE SET
    productor_nombre = EXCLUDED.productor_nombre, estado = EXCLUDED.estado,
    total_lotes = EXCLUDED.total_lotes, total_cajas = EXCLUDED.total_cajas,
    cajas_vendidas = EXCLUDED.cajas_vendidas, cajas_disponibles = EXCLUDED.cajas_disponibles,
    total_vendido = EXCLUDED.total_vendido, actualizado_en = EXCLUDED.actualizado_en`;

const UPSERT_UNA = upsert('AND e.id = $1');
const UPSERT_TODAS = upsert('');

export class ProyeccionPostgres implements IProyeccion {
  async refrescarEntrada(entradaId: number): Promise<void> {
    await PostgresClient.obtener().query(UPSERT_UNA, [entradaId]);
  }

  async reconstruir(): Promise<number> {
    const r = await PostgresClient.obtener().query(UPSERT_TODAS);
    return r.rowCount ?? 0;
  }

  async listar(f: FiltroProyeccion, p: Paginacion): Promise<Resultado<ProyeccionEntrada>> {
    const condiciones: string[] = [];
    const valores: unknown[] = [];
    if (f.estado !== undefined) {
      valores.push(f.estado);
      condiciones.push(`estado = $${valores.length}`);
    }
    if (f.productorId !== undefined) {
      valores.push(f.productorId);
      condiciones.push(`productor_id = $${valores.length}`);
    }
    const sql = condiciones.length ? `WHERE ${condiciones.join(' AND ')}` : '';
    const db = PostgresClient.obtener();
    const total = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM proyeccion_entradas ${sql}`,
      valores,
    );
    const filas = await db.query(
      `SELECT entrada_id, productor_id, productor_nombre, estado, fecha::text AS fecha, total_lotes,
              total_cajas, cajas_vendidas, cajas_disponibles, total_vendido, actualizado_en
         FROM proyeccion_entradas ${sql}
        ORDER BY actualizado_en DESC, entrada_id DESC
        LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
      [...valores, p.limit, (p.page - 1) * p.limit],
    );
    return {
      total: Number(total.rows[0]?.n ?? 0),
      data: filas.rows.map((r) => ({
        entradaId: r.entrada_id,
        productorId: r.productor_id,
        productorNombre: r.productor_nombre,
        estado: r.estado,
        fecha: r.fecha,
        totalLotes: r.total_lotes,
        totalCajas: r.total_cajas,
        cajasVendidas: r.cajas_vendidas,
        cajasDisponibles: r.cajas_disponibles,
        totalVendido: Number(r.total_vendido),
        actualizadoEn: r.actualizado_en,
      })),
    };
  }
}
