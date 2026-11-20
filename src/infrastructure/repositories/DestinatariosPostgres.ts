import type { IDestinatarios } from '../../application/ports/INotificacionRepository';
import { PostgresClient } from '../database/PostgresClient';

export class DestinatariosPostgres implements IDestinatarios {
  async idsPorRol(roles: readonly string[]): Promise<number[]> {
    const { rows } = await PostgresClient.obtener().query<{ id: number }>(
      'SELECT id FROM usuarios WHERE rol = ANY($1::text[]) AND activo = TRUE ORDER BY id',
      [roles],
    );
    return rows.map((fila) => fila.id);
  }
}
