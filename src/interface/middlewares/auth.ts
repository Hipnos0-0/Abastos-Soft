import type { IncomingMessage } from 'node:http';
import { AppError } from '../../application/errors';
import type { Rol } from '../../domain/Rol';
import { tokenService } from '../../composition';

export interface UsuarioAutenticado {
  id: number;
  rol: Rol;
}

/** Valida el header Authorization: Bearer <jwt>. Lanza 401 si falta o es inválido. */
export function autenticar(req: IncomingMessage): UsuarioAutenticado {
  const cabecera = req.headers.authorization;
  if (!cabecera?.startsWith('Bearer ')) throw new AppError(401, 'Token requerido');
  try {
    const payload = tokenService.verificarAcceso(cabecera.slice(7));
    return { id: payload.sub, rol: payload.rol };
  } catch {
    throw new AppError(401, 'Token inválido o expirado');
  }
}

/** RBAC: lanza 403 si el rol del usuario no está permitido. */
export function requerirRol(usuario: UsuarioAutenticado, ...permitidos: Rol[]): void {
  if (!permitidos.includes(usuario.rol)) {
    throw new AppError(403, 'No tienes permiso para realizar esta acción');
  }
}
