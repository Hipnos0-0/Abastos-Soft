// src/components/users/users_routes.ts
import { Express } from 'express';
import { body } from 'express-validator';
import { UserController } from './users_controller';
import { validate, validateId } from '../../utils/validator';
import { authorize, requirePermission } from '../../utils/auth_util';
import { Rights } from '../../utils/common';

const strongPassword = (field: string) => body(field)
  .isLength({ min: 6, max: 12 }).withMessage('La contraseña debe tener entre 6 y 12 caracteres')
  .isStrongPassword({ minLength: 6, minLowercase: 1, minUppercase: 1, minNumbers: 1, minSymbols: 1 })
  .withMessage('La contraseña debe incluir al menos una mayúscula, una minúscula, un número y un símbolo especial');

export const validUserInput = [
  body('fullname').trim().notEmpty().withMessage('El nombre completo es obligatorio'),
  body('username').trim().notEmpty().isLength({ min: 4, max: 30 }).withMessage('El usuario debe tener entre 4 y 30 caracteres'),
  body('email').isEmail().withMessage('Debe proporcionar un correo electrónico válido'),
  strongPassword('password'),
  body('role_ids').isArray().withMessage('Debe proporcionar un arreglo de UUIDs de roles válidos')
];

export const validLogin = [
  body('email').isString().isEmail().withMessage('Debe proporcionar un correo electrónico válido'),
  body('password').isString().notEmpty().withMessage('La contraseña es obligatoria')
];

export const validForgotPassword = [
  body('email').isString().isEmail().withMessage('Debe proporcionar un correo electrónico válido')
];

export const validResetPassword = [
  body('token').isString().notEmpty().withMessage('El token es obligatorio'),
  strongPassword('newPassword')
];

export const validChangePassword = [
  body('currentPassword').notEmpty().withMessage('La contraseña actual es obligatoria'),
  strongPassword('newPassword')
];

export class UserRoutes {
  private baseEndPoint = '/api/users';

  constructor(app: Express) {
    const controller = new UserController();

    // Rutas públicas (sin token)
    app.post(this.baseEndPoint + '/login', validate(validLogin), controller.login);
    app.post(this.baseEndPoint + '/forgot-password', validate(validForgotPassword), controller.forgotPassword);
    app.post(this.baseEndPoint + '/reset-password', validate(validResetPassword), controller.resetPassword);

    // Cualquier usuario autenticado puede cambiar su propia contraseña; no requiere permiso especial
    app.post(this.baseEndPoint + '/change-password', authorize, validate(validChangePassword), controller.changePasswordHandler);

    app.route(this.baseEndPoint)
      .get(authorize, requirePermission(Rights.USERS.GET_ALL), controller.getAllHandler)
      .post(authorize, requirePermission(Rights.USERS.ADD), validate(validUserInput), controller.addHandler);

    app.route(this.baseEndPoint + '/:id')
      .all(validateId)
      .get(authorize, requirePermission(Rights.USERS.GET_DETAILS), controller.getOneHandler)
      .put(authorize, requirePermission(Rights.USERS.EDIT), validate(validUserInput), controller.updateHandler)
      .delete(authorize, requirePermission(Rights.USERS.DELETE), controller.deleteHandler);
  }
}
