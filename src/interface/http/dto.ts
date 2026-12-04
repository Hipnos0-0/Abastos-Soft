import { z } from 'zod';
import { AppError } from '../../application/errors';

export const registroDto = z.strictObject({
  nombre: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(255),
  password: z.string().min(8).max(72),
});

export const loginDto = z.strictObject({
  email: z.string().trim().email(),
  password: z.string().min(1),
});

export const refreshDto = z.strictObject({
  refreshToken: z.string().min(1),
});

export const logoutDto = z.strictObject({
  refreshToken: z.string().min(1).optional(),
});

export function validar<T>(esquema: z.ZodType<T>, datos: unknown): T {
  const resultado = esquema.safeParse(datos);
  if (!resultado.success) {
    const detalles = resultado.error.issues.map((i) => ({
      campo: i.path.join('.'),
      mensaje: i.message,
    }));
    throw new AppError(400, 'Datos inválidos', detalles);
  }
  return resultado.data;
}
