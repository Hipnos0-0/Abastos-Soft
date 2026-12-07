import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { env } from '../../config/env';
import { ESQUEMAS } from './esquemas';

/** Singleton del DataSource de TypeORM (uno por proceso). */
export class TypeOrmClient {
  private static instancia: DataSource | null = null;
  private static iniciando: Promise<DataSource> | null = null;

  private constructor() {}

  static obtener(): Promise<DataSource> {
    if (TypeOrmClient.instancia?.isInitialized) return Promise.resolve(TypeOrmClient.instancia);
    TypeOrmClient.iniciando ??= TypeOrmClient.crear(false)
      .initialize()
      .then((ds) => {
        TypeOrmClient.instancia = ds;
        return ds;
      })
      .catch((err: unknown) => {
        TypeOrmClient.iniciando = null;
        throw err;
      });
    return TypeOrmClient.iniciando;
  }

  /** Crea o actualiza las tablas. Se llama solo desde el proceso primario. */
  static async sincronizar(): Promise<void> {
    const ds = TypeOrmClient.crear(true);
    await ds.initialize();
    await ds.destroy();
  }

  static async cerrar(): Promise<void> {
    if (TypeOrmClient.instancia?.isInitialized) await TypeOrmClient.instancia.destroy();
    TypeOrmClient.instancia = null;
    TypeOrmClient.iniciando = null;
  }

  private static crear(sincronizar: boolean): DataSource {
    return new DataSource({
      type: 'postgres',
      host: env.db.host,
      port: env.db.port,
      username: env.db.user,
      password: env.db.password,
      database: env.db.database,
      entities: ESQUEMAS,
      synchronize: sincronizar,
      logging: false,
      extra: { max: env.db.poolMax },
    });
  }
}
