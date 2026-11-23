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

  // e3.2: bitácora de auditoría y eventos de dominio. Son de solo anexar: un trigger de
  // PostgreSQL impide UPDATE, DELETE y TRUNCATE aunque alguien tenga acceso a la base.
  await PostgresClient.obtener().query(`
    CREATE TABLE IF NOT EXISTS audit_logs (
      id               BIGSERIAL PRIMARY KEY,
      usuario_id       INT,
      ip               VARCHAR(64),
      entidad          VARCHAR(60) NOT NULL,
      entidad_id       INT         NOT NULL,
      accion           VARCHAR(40) NOT NULL,
      estado_previo    JSONB,
      estado_posterior JSONB,
      creado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS "IDX_audit_entidad" ON audit_logs (entidad, entidad_id);
    CREATE INDEX IF NOT EXISTS "IDX_audit_creado" ON audit_logs (creado_en DESC);

    CREATE TABLE IF NOT EXISTS eventos_dominio (
      id         BIGSERIAL PRIMARY KEY,
      tipo       VARCHAR(60) NOT NULL,
      agregado   VARCHAR(60) NOT NULL,
      agregado_id INT        NOT NULL,
      datos      JSONB       NOT NULL,
      usuario_id INT,
      creado_en  TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS "IDX_eventos_tipo" ON eventos_dominio (tipo, creado_en DESC);
    CREATE INDEX IF NOT EXISTS "IDX_eventos_agregado" ON eventos_dominio (agregado, agregado_id);

    CREATE OR REPLACE FUNCTION bloquear_modificacion() RETURNS trigger AS $$
    BEGIN
      RAISE EXCEPTION 'Registro inmutable: % no permitido en %', TG_OP, TG_TABLE_NAME
        USING ERRCODE = '42501';
    END;
    $$ LANGUAGE plpgsql;

    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_audit_inmutable') THEN
        CREATE TRIGGER trg_audit_inmutable BEFORE UPDATE OR DELETE ON audit_logs
          FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();
        CREATE TRIGGER trg_audit_sin_truncate BEFORE TRUNCATE ON audit_logs
          FOR EACH STATEMENT EXECUTE FUNCTION bloquear_modificacion();
      END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'trg_eventos_inmutable') THEN
        CREATE TRIGGER trg_eventos_inmutable BEFORE UPDATE OR DELETE ON eventos_dominio
          FOR EACH ROW EXECUTE FUNCTION bloquear_modificacion();
        CREATE TRIGGER trg_eventos_sin_truncate BEFORE TRUNCATE ON eventos_dominio
          FOR EACH STATEMENT EXECUTE FUNCTION bloquear_modificacion();
      END IF;
    END $$;

    -- Modelo de lectura (CQRS): una fila por entrada, lista para consultar sin joins
    CREATE TABLE IF NOT EXISTS proyeccion_entradas (
      entrada_id        INT PRIMARY KEY,
      productor_id      INT          NOT NULL,
      productor_nombre  VARCHAR(120) NOT NULL,
      estado            VARCHAR(30)  NOT NULL,
      fecha             DATE         NOT NULL,
      total_lotes       INT          NOT NULL DEFAULT 0,
      total_cajas       INT          NOT NULL DEFAULT 0,
      cajas_vendidas    INT          NOT NULL DEFAULT 0,
      cajas_disponibles INT          NOT NULL DEFAULT 0,
      total_vendido     NUMERIC(14,2) NOT NULL DEFAULT 0,
      actualizado_en    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS "IDX_proyeccion_estado" ON proyeccion_entradas (estado, actualizado_en DESC);
    CREATE INDEX IF NOT EXISTS "IDX_proyeccion_productor" ON proyeccion_entradas (productor_id);
  `);
}
