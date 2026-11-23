import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { enviarJson } from '../http/respuestas';
import { validar } from '../http/dto';
import { paginacionDto } from '../http/dto-negocio';
import { autenticar, requerirRol } from '../middlewares/auth';
import { consultasService } from '../../composition';

const entero = z.coerce.number().int().positive().max(2_147_483_647);
const fecha = z
  .string()
  .refine((v) => !Number.isNaN(Date.parse(v)), 'Debe ser una fecha válida (AAAA-MM-DD)');
/** "hasta" con solo la fecha incluye el día completo. */
const fechaFin = fecha.transform((v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T23:59:59.999` : v));
const texto = z.string().trim().min(1).max(60);

const auditoriaDto = paginacionDto.extend({
  entidad: texto.optional(),
  entidadId: entero.optional(),
  usuarioId: entero.optional(),
  accion: texto.optional(),
  desde: fecha.optional(),
  hasta: fechaFin.optional(),
});
const eventosDto = paginacionDto.extend({
  tipo: texto.optional(),
  agregado: texto.optional(),
  agregadoId: entero.optional(),
  desde: fecha.optional(),
  hasta: fechaFin.optional(),
});
const proyeccionDto = paginacionDto.extend({
  estado: texto.optional(),
  productor: entero.optional(),
});

const RUTAS = ['/api/v1/audit-logs', '/api/v1/eventos', '/api/v1/proyecciones/entradas'];

/** Convierte los parámetros de la URL en un objeto plano (solo los que vienen). */
function parametros(params: URLSearchParams): Record<string, string> {
  return Object.fromEntries(params.entries());
}

/**
 * Trazabilidad y consultas (e3.2). Todo es de solo lectura:
 *   GET /api/v1/audit-logs              bitácora inmutable (administrador)
 *   GET /api/v1/eventos                 eventos de dominio (administrador)
 *   GET /api/v1/proyecciones/entradas   modelo de lectura CQRS (administrador, báscula, andén)
 * Cualquier otro método responde 405: la bitácora no se edita ni se borra por la API.
 */
export async function manejarTrazabilidad(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
  params: URLSearchParams,
): Promise<boolean> {
  if (!RUTAS.includes(path)) return false;

  const usuario = autenticar(req); // 401
  requerirRol(
    usuario,
    ...(path === '/api/v1/proyecciones/entradas'
      ? (['administrador_bodega', 'cajero_bascula', 'encargado_anden'] as const)
      : (['administrador_bodega'] as const)),
  ); // 403

  if (metodo !== 'GET') {
    res.setHeader('Allow', 'GET');
    enviarJson(res, 405, { error: 'Método no permitido: este recurso es de solo lectura' });
    return true;
  }

  if (path === '/api/v1/audit-logs') {
    const { page, limit, ...f } = validar(auditoriaDto, parametros(params));
    enviarJson(res, 200, await consultasService.auditoria(f, { page, limit }));
  } else if (path === '/api/v1/eventos') {
    const { page, limit, ...f } = validar(eventosDto, parametros(params));
    enviarJson(res, 200, await consultasService.eventos(f, { page, limit }));
  } else {
    const { page, limit, estado, productor } = validar(proyeccionDto, parametros(params));
    enviarJson(
      res,
      200,
      await consultasService.entradas({ estado, productorId: productor }, { page, limit }),
    );
  }
  return true;
}
