import { PostgresClient } from './PostgresClient';
import { ROLES } from '../../domain/Rol';

export async function migrar(): Promise<void> {
  const roles = ROLES.map((r) => `'${r}'`).join(', ');
  await PostgresClient.obtener().query(`
    CREATE TABLE IF NOT EXISTS usuarios (
      id            SERIAL PRIMARY KEY,
      nombre        VARCHAR(120) NOT NULL,
      email         VARCHAR(255) NOT NULL UNIQUE,
      password_hash VARCHAR(100) NOT NULL,
      rol           VARCHAR(30)  NOT NULL CHECK (rol IN (${roles})),
      activo        BOOLEAN      NOT NULL DEFAULT TRUE,
      creado_en     TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    )
  `);
}
