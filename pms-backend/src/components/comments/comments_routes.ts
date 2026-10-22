// src/components/comments/comments_routes.ts
import { Express } from 'express';
import { body } from 'express-validator';
import { CommentController } from './comments_controller';
import { validate, validateId } from '../../utils/validator';
import { authorize, requirePermission } from '../../utils/auth_util';
import { Rights } from '../../utils/common';

export const validCommentCreate = [
  body('comment').trim().notEmpty().withMessage('El comentario es obligatorio'),
  body('task_id').isUUID().withMessage('task_id debe ser un UUID válido'),
  body('supported_files').optional({ values: 'null' }).isString().withMessage('supported_files debe ser texto')
];

export const validCommentUpdate = [
  body('comment').trim().notEmpty().withMessage('El comentario es obligatorio'),
  body('supported_files').optional({ values: 'null' }).isString().withMessage('supported_files debe ser texto')
];

export class CommentRoutes {
  private baseEndPoint = '/api/comments';

  constructor(app: Express) {
    const controller = new CommentController();

    app.route(this.baseEndPoint)
      .get(authorize, requirePermission(Rights.COMMENTS.GET_ALL), controller.getAllHandler)
      .post(authorize, requirePermission(Rights.COMMENTS.ADD), validate(validCommentCreate), controller.addHandler);

    app.route(`${this.baseEndPoint}/:id`)
      .all(validateId)
      .get(authorize, requirePermission(Rights.COMMENTS.GET_DETAILS), controller.getDetailsHandler)
      .put(authorize, requirePermission(Rights.COMMENTS.EDIT), validate(validCommentUpdate), controller.updateHandler)
      .delete(authorize, requirePermission(Rights.COMMENTS.DELETE), controller.deleteHandler);
  }
}
