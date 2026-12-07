import { PostgresClient } from './PostgresClient';

export interface ConexionesPostgres {
  activas: number;
  maximas: number;
}

/** Consultas de diagnóstico de PostgreSQL (SQL fuera de las rutas, en la capa de infraestructura). */
export class ConsultasSistema {
  async ping(): Promise<void> {
    await PostgresClient.obtener().query('SELECT 1');
  }

  async conexiones(): Promise<ConexionesPostgres> {
    const { rows } = await PostgresClient.obtener().query<ConexionesPostgres>(
      `SELECT (SELECT count(*)::int FROM pg_stat_activity WHERE datname = current_database()) AS activas,
              current_setting('max_connections')::int AS maximas`,
    );
    return rows[0]!;
  }
}

export const consultasSistema = new ConsultasSistema();
