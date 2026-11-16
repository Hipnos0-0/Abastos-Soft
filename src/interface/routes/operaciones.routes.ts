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
import { autenticar, requerirRol } from '../middlewares/auth';
import { operacionesService } from '../../composition';

interface Operacion {
  roles: Rol[];
  ejecutar(cuerpo: unknown): Promise<unknown>;
}

function definir<T>(
  roles: Rol[],
  dto: z.ZodType<T>,
  accion: (datos: T) => Promise<unknown>,
): Operacion {
  return { roles, ejecutar: (cuerpo) => accion(validar(dto, cuerpo)) };
}

/** Operaciones transaccionales (e2.2). Todas son POST y responden 201. */
const OPERACIONES = new Map<string, Operacion>([
  [
    '/api/v1/entradas',
    definir(['administrador_bodega', 'encargado_anden'], entradaOperacionDto, (d) =>
      operacionesService.registrarEntrada(d),
    ),
  ],
  [
    '/api/v1/ventas-mayoreo',
    definir(['administrador_bodega', 'cajero_bascula'], ventaOperacionDto, (d) =>
      operacionesService.registrarVenta(d),
    ),
  ],
  [
    '/api/v1/liquidaciones',
    definir(['administrador_bodega'], liquidacionOperacionDto, (d) =>
      operacionesService.liquidar(d),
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
  enviarJson(res, 201, await operacion.ejecutar(await leerJson(req))); // 400, 404, 409, 422
  return true;
}
