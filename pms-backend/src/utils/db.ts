// src/utils/db.ts
import { DataSource, EntityTarget, ObjectLiteral, Repository } from 'typeorm';
import { IServerConfig } from './config';
import config from '../../server_config.json';
import { Roles } from '../components/roles/roles_entity';
import { Users } from '../components/users/users_entity';
import { Projects } from '../components/projects/projects_entity';
import { Tasks } from '../components/tasks/tasks_entity';
import { Comments } from '../components/comments/comments_entity';
import { TaskHistory } from '../components/tasks/task_history_entity';
import { DomainEventRecord } from '../events/domain_event_entity';
import { installChangeCapture } from '../events/cdc_setup';

export class DatabaseUtil {
  // Una sola conexión compartida por toda la aplicación
  private static dataSource: DataSource | null = null;
  private static ready: Promise<void> | null = null;
  public server_config: IServerConfig = config;

  constructor() {
    if (!DatabaseUtil.dataSource) {
      this.connectDatabase();
    }
  }

  private connectDatabase(): void {
    const db_config = this.server_config.db_config;
    DatabaseUtil.dataSource = new DataSource({
      type: 'postgres',
      host: process.env.DB_HOST || db_config.host,
      port: Number(process.env.DB_PORT) || db_config.port,
      username: process.env.DB_USER || db_config.username,
      password: process.env.DB_PASSWORD || db_config.password,
      database: process.env.DB_NAME || db_config.dbname,
      entities: [Roles, Users, Projects, Tasks, Comments, TaskHistory, DomainEventRecord],
      synchronize: true, // Sincroniza esquemas físicamente en PostgreSQL
      logging: false
    });

    const dataSource = DatabaseUtil.dataSource;
    DatabaseUtil.ready = dataSource.initialize()
      .then(() => installChangeCapture(dataSource).catch((error) => {
        console.error(`[ERROR] No se pudo instalar la captura de cambios (CDC): ${error.message}`);
      }))
      .then(() => {
        console.log('Connected to the database with all entities synchronized');
      })
      .catch((error) => {
        console.log('Error connecting to database:', error);
      });
  }

  // Espera a que la conexión termine. Lo usa el modo --init.
  public async waitForConnection(): Promise<void> {
    if (DatabaseUtil.ready) {
      await DatabaseUtil.ready;
    }
    if (!DatabaseUtil.dataSource?.isInitialized) {
      throw new Error('No se pudo conectar a la base de datos');
    }
  }

  public getRepository<T extends ObjectLiteral>(entity: EntityTarget<T>): Repository<T> {
    return this.getDataSource().getRepository(entity);
  }

  // Necesario para transacciones (QueryRunner)
  public getDataSource(): DataSource {
    if (!DatabaseUtil.dataSource) {
      throw new Error('La conexión a la base de datos no ha sido inicializada');
    }
    return DatabaseUtil.dataSource;
  }
}
