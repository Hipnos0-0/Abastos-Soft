// src/components/roles/roles_controller.ts
import { Request, Response } from 'express';
import { In } from 'typeorm';
import { RolesService } from './roles_service';
import { Roles } from './roles_entity';
import { parsePagination, Rights } from '../../utils/common';
import { DatabaseUtil } from '../../utils/db';
import { isUuid } from '../../utils/validator';

export class RolesUtil {
  // Devuelve la lista de todos los permisos atómicos definidos en common.ts
  public static getAllPermissionsFromRights(): string[] {
    const all = Object.values(Rights)
      .flatMap((module) => Object.values(module))
      .flatMap((value) => value.split(','));
    return [...new Set(all)];
  }

  // Une los permisos de todos los roles del usuario. Los ids que no son UUID se ignoran
  // (por ejemplo, valores de prueba), porque Postgres rechazaría la consulta.
  public static async getAllRightsFromRoles(roleIds: string[]): Promise<string[]> {
    const validIds = (roleIds ?? []).filter(isUuid);
    if (validIds.length === 0) return [];

    const roles = await new DatabaseUtil().getRepository(Roles).find({ where: { role_id: In(validIds) } });
    const rights = roles.flatMap((role) => role.rights.split(',')).filter(Boolean);
    return [...new Set(rights)];
  }
}

export class RoleController {
  // Se usan funciones flecha para que 'this' no se pierda al pasarlas a las rutas.
  // El servicio se crea dentro de cada petición, porque la BD aún no está lista al arrancar.

  public addHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new RolesService();
    const result = await service.create(req.body);
    res.status(result.statusCode).json(result);
  };

  public getAllHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new RolesService();
    const { page, limit } = parsePagination(req.query);
    const name = typeof req.query.name === 'string' ? req.query.name : undefined;
    const result = await service.findPaginated(name ? { name } : {}, page, limit);
    res.status(result.statusCode).json(result);
  };

  public getOneHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new RolesService();
      const result = await service.findOne(String(req.params.id));
    res.status(result.statusCode).json(result);
  };

  public updateHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new RolesService();
    const result = await service.update(String(req.params.id), req.body);
    res.status(result.statusCode).json(result);
  };

  public deleteHandler = async (req: Request, res: Response): Promise<void> => {
    const service = new RolesService();
    const result = await service.delete(String(req.params.id));
    res.status(result.statusCode).json(result);
  };
}
