import cluster from 'node:cluster';
import os from 'node:os';
import http from 'node:http';
import { router } from './router';
import { env } from './config/env';
import { migrar } from './infrastructure/database/migrar';
import { PostgresClient } from './infrastructure/database/PostgresClient';
import { TypeOrmClient } from './infrastructure/orm/TypeOrmClient';
import { colaNotificaciones, procesadorReportes, proyeccion } from './composition';

async function iniciarPrimario(): Promise<void> {
  try {
    await migrar();
    await TypeOrmClient.sincronizar();
    // Modelo de lectura (CQRS): se reconstruye al arrancar para incluir datos anteriores
    console.log(`Proyección de entradas lista (${await proyeccion.reconstruir()} filas)`);
    console.log('Migraciones aplicadas');
  } catch (err) {
    console.warn('No se pudo migrar la BD (¿docker compose up -d?):', (err as Error).message);
  } finally {
    await PostgresClient.cerrar();
  }

  const numCPUs = os.cpus().length;
  console.log(`Proceso primario ${process.pid}. Levantando ${numCPUs} workers...`);

  for (let i = 0; i < numCPUs; i++) cluster.fork();

  cluster.on('exit', (worker, code, señal) => {
    console.log(`Worker ${worker.process.pid} murió (${señal || code}). Levantando reemplazo...`);
    cluster.fork();
  });
}

function iniciarWorker(): void {
  const server = http.createServer(router);
  colaNotificaciones.iniciarWorker();

  server.listen(env.port, () => {
    console.log(`Worker ${process.pid} escuchando en http://localhost:${env.port}`);
  });

  function apagarOrdenadamente(señal: string): void {
    console.log(`Worker ${process.pid} recibió ${señal}. Cerrando conexiones en curso...`);
    server.close(() => {
      void Promise.allSettled([colaNotificaciones.cerrar(), procesadorReportes.cerrar()]).finally(
        () => {
          console.log(`Worker ${process.pid} cerrado correctamente.`);
          process.exit(0);
        },
      );
    });
    setTimeout(() => process.exit(1), 10000).unref();
  }

  process.on('SIGINT', () => apagarOrdenadamente('SIGINT'));
  process.on('SIGTERM', () => apagarOrdenadamente('SIGTERM'));
}

if (cluster.isPrimary) {
  void iniciarPrimario();
} else {
  iniciarWorker();
}
