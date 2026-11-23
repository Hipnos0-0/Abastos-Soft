import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import type { Rol } from '../../domain/Rol';
import { enviarJson, leerJson } from '../http/respuestas';
import { validar } from '../http/dto';
import {
  entradaOperacionDto,
  liquidacionOperacionDto,
  ventaOperacionDto,
} from '../http/dto-operaciones';
import { ipDe } from '../http/cliente';
import { autenticar, requerirRol } from '../middlewares/auth';
import type { ContextoActor } from '../../domain/entities/Trazabilidad';
import { operacionesService } from '../../composition';

interface Operacion {
  roles: Rol[];
  ejecutar(cuerpo: unknown, ctx: ContextoActor): Promise<unknown>;
}

function definir<T>(
  roles: Rol[],
  dto: z.ZodType<T>,
  accion: (datos: T, ctx: ContextoActor) => Promise<unknown>,
): Operacion {
  return { roles, ejecutar: (cuerpo, ctx) => accion(validar(dto, cuerpo), ctx) };
}

/** Operaciones transaccionales (e2.2). Todas son POST y responden 201. */
const OPERACIONES = new Map<string, Operacion>([
  [
    '/api/v1/entradas',
    definir(['administrador_bodega', 'encargado_anden'], entradaOperacionDto, (d, ctx) =>
      operacionesService.registrarEntrada(d, ctx),
    ),
  ],
  [
    '/api/v1/ventas-mayoreo',
    definir(['administrador_bodega', 'cajero_bascula'], ventaOperacionDto, (d, ctx) =>
      operacionesService.registrarVenta(d, ctx),
    ),
  ],
  [
    '/api/v1/liquidaciones',
    definir(['administrador_bodega'], liquidacionOperacionDto, (d, ctx) =>
      operacionesService.liquidar(d, ctx),
    ),
  ],
]);

/** Devuelve true si la petición era una operación transaccional y ya fue respondida. */
export async function manejarOperacion(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
): Promise<boolean> {
  const operacion = OPERACIONES.get(path);
  if (!operacion || metodo !== 'POST') return false;

  const usuario = autenticar(req); // 401
  requerirRol(usuario, ...operacion.roles); // 403
  const ctx: ContextoActor = { actorId: usuario.id, ip: ipDe(req) };
  enviarJson(res, 201, await operacion.ejecutar(await leerJson(req), ctx)); // 400, 404, 409, 422
  return true;
}
