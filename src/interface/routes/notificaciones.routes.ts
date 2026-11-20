import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { AppError } from '../../application/errors';
import { enviarJson } from '../http/respuestas';
import { validar } from '../http/dto';
import { paginacionDto } from '../http/dto-negocio';
import { autenticar, requerirRol } from '../middlewares/auth';
import { colaNotificaciones, notificacionesService } from '../../composition';

const ID_MAXIMO = 2_147_483_647;

const consultaDto = paginacionDto.extend({
  leida: z.enum(['true', 'false']).optional(),
});

/**
 * Bandeja de notificaciones del usuario autenticado (e3.1):
 *   GET   /api/v1/notificaciones                  ?page=&limit=&leida=true|false
 *   GET   /api/v1/notificaciones/unread-count
 *   PATCH /api/v1/notificaciones/leer-todas
 *   PATCH /api/v1/notificaciones/:id/leida
 *   GET   /api/v1/notificaciones/cola             (solo administrador: estado de la cola y la DLQ)
 */
export async function manejarNotificaciones(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
  params: URLSearchParams,
): Promise<boolean> {
  if (path !== '/api/v1/notificaciones' && !path.startsWith('/api/v1/notificaciones/')) {
    return false;
  }

  const marcar = /^\/api\/v1\/notificaciones\/(\d+)\/leida$/.exec(path);
  const ruta =
    metodo === 'GET' && path === '/api/v1/notificaciones'
      ? 'listar'
      : metodo === 'GET' && path === '/api/v1/notificaciones/unread-count'
        ? 'contar'
        : metodo === 'GET' && path === '/api/v1/notificaciones/cola'
          ? 'cola'
          : metodo === 'PATCH' && path === '/api/v1/notificaciones/leer-todas'
            ? 'todas'
            : metodo === 'PATCH' && marcar
              ? 'marcar'
              : null;
  if (!ruta) return false;

  const usuario = autenticar(req); // 401

  switch (ruta) {
    case 'listar': {
      const consulta = validar(consultaDto, {
        page: params.get('page') ?? undefined,
        limit: params.get('limit') ?? undefined,
        leida: params.get('leida') ?? undefined,
      });
      enviarJson(
        res,
        200,
        await notificacionesService.listar(usuario.id, {
          page: consulta.page,
          limit: consulta.limit,
          leida: consulta.leida === undefined ? undefined : consulta.leida === 'true',
        }),
      );
      return true;
    }
    case 'contar':
      enviarJson(res, 200, { count: await notificacionesService.contarNoLeidas(usuario.id) });
      return true;
    case 'cola':
      requerirRol(usuario, 'administrador_bodega'); // 403
      enviarJson(res, 200, await colaNotificaciones.estado());
      return true;
    case 'todas':
      enviarJson(res, 200, {
        actualizadas: await notificacionesService.marcarTodasLeidas(usuario.id),
      });
      return true;
    case 'marcar': {
      const id = Number(marcar![1]);
      if (id > ID_MAXIMO) throw new AppError(404, 'Notificación no encontrada');
      enviarJson(res, 200, await notificacionesService.marcarLeida(id, usuario.id));
      return true;
    }
  }
}
