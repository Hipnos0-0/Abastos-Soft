// src/utils/auth_util.ts
import { Request, Response, NextFunction } from 'express';
import * as jwt from 'jsonwebtoken';
import { SERVER_CONST } from './common';
import { RolesUtil } from '../components/roles/roles_controller';
import { UsersUtil } from '../components/users/users_controller';

const unauthorized = (res: Response, message: string) =>
  res.status(401).json({ statusCode: 401, status: 'error', message });

export const authorize = async (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return unauthorized(res, 'Token de autorización ausente');
  }

  let decoded: { username?: string };
  try {
    decoded = jwt.verify(authHeader.split(' ')[1], SERVER_CONST.JWTSECRET) as { username?: string };
  } catch {
    return unauthorized(res, 'Token de autorización inválido o expirado');
  }

  // El token de recuperación de contraseña también usa la misma clave, pero no trae username.
  // Sin esta comprobación, where: { username: undefined } devolvería el primer usuario de la tabla.
  if (!decoded.username) {
    return unauthorized(res, 'Token de autorización inválido o expirado');
  }

  const user = await UsersUtil.getUserFromUsername(decoded.username);
  if (!user) {
    return unauthorized(res, 'Usuario del token no encontrado');
  }

  req.user = {
    user_id: user.user_id,
    username: user.username,
    email: user.email,
    rights: await RolesUtil.getAllRightsFromRoles(user.role_ids)
  };

  next();
};

export const hasPermission = (userRights: string[] | undefined, requiredRight: string): boolean => {
  if (!userRights || !Array.isArray(userRights)) return false;
  return userRights.includes(requiredRight);
};

// Debe ir después de authorize, porque necesita req.user.rights
export const requirePermission = (requiredRight: string) =>
  (req: Request, res: Response, next: NextFunction) => {
    if (!hasPermission(req.user?.rights, requiredRight)) {
      return res.status(403).json({ statusCode: 403, status: 'error', message: 'No tiene permisos para realizar esta acción' });
    }
    next();
  };
