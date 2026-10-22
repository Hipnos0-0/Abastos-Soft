// src/utils/validator.ts
import { Request, Response, NextFunction } from 'express';
import { validationResult, ValidationChain } from 'express-validator';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const isUuid = (value: unknown): boolean => typeof value === 'string' && UUID_REGEX.test(value);

// Responde 404 si :id no es un UUID, en vez de dejar que Postgres falle con un 500
export const validateId = (req: Request, res: Response, next: NextFunction) => {
  if (isUuid(req.params.id)) return next();
  return res.status(404).json({ statusCode: 404, status: 'error', message: 'Recurso no encontrado' });
};

export const validate = (validations: ValidationChain[]) => {
  return async (req: Request, res: Response, next: NextFunction) => {
    for (let validation of validations) {
      const result = await validation.run(req);
      if (!result.isEmpty()) break;
    }

    const errors = validationResult(req);
    if (errors.isEmpty()) {
      return next();
    }

    const formattedErrors = errors.array().map(err => ({
      [err.type === 'field' ? err.path : 'param']: err.msg
    }));

    return res.status(400).json({
      statusCode: 400,
      status: 'error',
      errors: formattedErrors
    });
  };
};
