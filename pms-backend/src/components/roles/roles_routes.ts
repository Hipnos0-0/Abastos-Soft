// src/components/roles/roles_routes.ts
import { Express } from 'express';
import { RoleController, RolesUtil } from './roles_controller';
import { validate, validateId } from '../../utils/validator';
import { authorize, requirePermission } from '../../utils/auth_util';
import { Rights } from '../../utils/common';
import { body } from 'express-validator';

const validRoleInput = [
  body('name').trim().notEmpty().withMessage('El nombre es obligatorio'),
  body('description').isLength({ max: 200 }).withMessage('La descripción supera el límite de 200 caracteres'),
  body('rights').custom((value: string) => {
    if (!value) return true;
    const accessRights = value.split(',');
    const validRights = RolesUtil.getAllPermissionsFromRights();
    const areAllRightsValid = accessRights.every(right => validRights.includes(right));
    if (!areAllRightsValid) {
      throw new Error('Permisos o derechos inválidos');
    }
    return true;
  })
];

export class RoleRoutes {
  private baseEndPoint = '/api/roles';

  constructor(app: Express) {
    const controller = new RoleController();

    app.route(this.baseEndPoint)
      .get(authorize, requirePermission(Rights.ROLES.GET_ALL), controller.getAllHandler)
      .post(authorize, requirePermission(Rights.ROLES.ADD), validate(validRoleInput), controller.addHandler);

    app.route(this.baseEndPoint + '/:id')
      .all(validateId)
      .get(authorize, requirePermission(Rights.ROLES.GET_DETAILS), controller.getOneHandler)
      .put(authorize, requirePermission(Rights.ROLES.EDIT), validate(validRoleInput), controller.updateHandler)
      .delete(authorize, requirePermission(Rights.ROLES.DELETE), controller.deleteHandler);
  }
}
