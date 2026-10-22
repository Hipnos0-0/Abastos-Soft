// src/main.ts
import 'dotenv/config';
import './utils/threadpool';
import cluster from 'cluster';
import os from 'os';
import { ExpressServer } from './express_server';
import { DDLUtil } from './utils/ddl_util';
import { DatabaseUtil } from './utils/db';
import { CacheUtil } from './utils/cache_util';
import { UsersUtil } from './components/users/users_controller';

if (process.argv.includes('--init')) {
  // Modo inicialización: crea el rol y el usuario por defecto, y termina
  console.log(`Proceso Maestro PID: ${process.pid}`);
  DDLUtil.init()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error('Error en --init:', error);
      process.exit(1);
    });
} else if (cluster.isPrimary) {
  const numCPUs = Number(process.env.WEB_CONCURRENCY) || os.cpus().length;
  console.log(`Master process ${process.pid} is running. Forking for ${numCPUs} CPUs...`);

  for (let i = 0; i < numCPUs; i++) {
    cluster.fork();
  }

  cluster.on('exit', (worker, code, signal) => {
    console.log(`Worker process ${worker.process.pid} died. Restarting...`);
    cluster.fork();
  });
} else {
  const server = new ExpressServer();

  // Conexión a Redis y precarga de caché. La precarga espera a que PostgreSQL esté lista
  new CacheUtil();
  new DatabaseUtil().waitForConnection()
    .then(() => UsersUtil.putAllUsersInCache())
    .catch((error) => console.error('Error en la precarga de caché:', error));

  process.on('uncaughtException', (error: Error) => {
    console.error(`Uncaught exception in worker process ${process.pid}:`, error);
    server.closeServer();
  });

  process.on('SIGINT', () => {
    console.log('Received SIGINT. Closing worker process...');
    server.closeServer();
  });

  process.on('SIGTERM', () => {
    console.log('Received SIGTERM. Closing worker process...');
    server.closeServer();
  });
}
