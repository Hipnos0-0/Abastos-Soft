import type {
  FiltroAuditoria,
  FiltroEventos,
  ITrazabilidadLectura,
  Paginacion,
  Resultado,
} from '../../application/ports/ITrazabilidad';
import type { AuditLog, EventoDominio } from '../../domain/entities/Trazabilidad';
import { PostgresClient } from '../database/PostgresClient';

/** Arma "WHERE a = $1 AND b = $2" solo con los filtros presentes (todo parametrizado). */
function donde(condiciones: Array<[string, unknown]>): { sql: string; valores: unknown[] } {
  const usados = condiciones.filter(([, valor]) => valor !== undefined);
  return {
    sql: usados.length
      ? `WHERE ${usados.map(([c], i) => c.replace('?', `$${i + 1}`)).join(' AND ')}`
      : '',
    valores: usados.map(([, valor]) => valor),
  };
}

/** Solo lectura: esta clase no tiene ningún método que escriba. */
export class TrazabilidadPostgres implements ITrazabilidadLectura {
  async listarAuditoria(f: FiltroAuditoria, p: Paginacion): Promise<Resultado<AuditLog>> {
    const { sql, valores } = donde([
      ['entidad = ?', f.entidad],
      ['entidad_id = ?', f.entidadId],
      ['usuario_id = ?', f.usuarioId],
      ['accion = ?', f.accion],
      ['creado_en >= ?', f.desde],
      ['creado_en <= ?', f.hasta],
    ]);
    const db = PostgresClient.obtener();
    const total = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM audit_logs ${sql}`,
      valores,
    );
    const filas = await db.query(
      `SELECT id, usuario_id, ip, entidad, entidad_id, accion, estado_previo, estado_posterior, creado_en
         FROM audit_logs ${sql}
        ORDER BY id DESC LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
      [...valores, p.limit, (p.page - 1) * p.limit],
    );
    return {
      total: Number(total.rows[0]?.n ?? 0),
      data: filas.rows.map((r) => ({
        id: Number(r.id),
        usuarioId: r.usuario_id,
        ip: r.ip,
        entidad: r.entidad,
        entidadId: r.entidad_id,
        accion: r.accion,
        estadoPrevio: r.estado_previo,
        estadoPosterior: r.estado_posterior,
        creadoEn: r.creado_en,
      })),
    };
  }

  async listarEventos(f: FiltroEventos, p: Paginacion): Promise<Resultado<EventoDominio>> {
    const { sql, valores } = donde([
      ['tipo = ?', f.tipo],
      ['agregado = ?', f.agregado],
      ['agregado_id = ?', f.agregadoId],
      ['creado_en >= ?', f.desde],
      ['creado_en <= ?', f.hasta],
    ]);
    const db = PostgresClient.obtener();
    const total = await db.query<{ n: string }>(
      `SELECT count(*) AS n FROM eventos_dominio ${sql}`,
      valores,
    );
    const filas = await db.query(
      `SELECT id, tipo, agregado, agregado_id, datos, usuario_id, creado_en
         FROM eventos_dominio ${sql}
        ORDER BY id DESC LIMIT $${valores.length + 1} OFFSET $${valores.length + 2}`,
      [...valores, p.limit, (p.page - 1) * p.limit],
    );
    return {
      total: Number(total.rows[0]?.n ?? 0),
      data: filas.rows.map((r) => ({
        id: Number(r.id),
        tipo: r.tipo,
        agregado: r.agregado,
        agregadoId: r.agregado_id,
        datos: r.datos,
        usuarioId: r.usuario_id,
        creadoEn: r.creado_en,
      })),
    };
  }
}
