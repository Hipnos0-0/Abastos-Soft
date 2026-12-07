import { Pool } from 'pg';
import { env } from '../../config/env';

/** Singleton: una sola instancia del pool por proceso. */
export class PostgresClient {
  private static instancia: Pool | null = null;

  private constructor() {}

  static obtener(): Pool {
    if (!PostgresClient.instancia) {
      PostgresClient.instancia = new Pool({ ...env.db, max: env.db.poolMax });
    }
    return PostgresClient.instancia;
  }

  static async ping(): Promise<void> {
    await PostgresClient.obtener().query('SELECT 1');
  }

  static async cerrar(): Promise<void> {
    if (PostgresClient.instancia) {
      await PostgresClient.instancia.end();
      PostgresClient.instancia = null;
    }
  }
}
