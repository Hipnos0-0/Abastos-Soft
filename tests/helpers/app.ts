import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { router } from '../../src/router';
import { PostgresClient } from '../../src/infrastructure/database/PostgresClient';
import { RedisClient } from '../../src/infrastructure/cache/RedisClient';
import { colaNotificaciones } from '../../src/composition';
import { TypeOrmClient } from '../../src/infrastructure/orm/TypeOrmClient';

const servidor = http.createServer(router);

export async function iniciarServidor(): Promise<void> {
  await new Promise<void>((resolver) => servidor.listen(0, resolver));
}

export async function detenerServidor(): Promise<void> {
  await new Promise<void>((resolver) => servidor.close(() => resolver()));
  await colaNotificaciones.cerrar();
  await TypeOrmClient.cerrar();
  await PostgresClient.cerrar();
  RedisClient.obtener().disconnect();
}

export function api(): ReturnType<typeof request> {
  const { port } = servidor.address() as AddressInfo;
  return request(`http://127.0.0.1:${port}`);
}
