import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { enviarJson, leerJson } from '../interface/http/respuestas';
import { validar } from '../interface/http/dto';
import { autenticar, requerirRol } from '../interface/middlewares/auth';

const MATRICULA = '20034474';

const notaDto = z.strictObject({
  codigo: z.string().min(4),
  cantidad: z.number().int().min(1),
});

export async function diagnostico(req: IncomingMessage, res: ServerResponse): Promise<void> {
  requerirRol(autenticar(req), 'administrador_bodega');
  enviarJson(res, 200, {
    matricula: MATRICULA,
    entidadPrincipal: 'ProductoAgricola',
    status: 'VERIFICADO_ZERO_AI',
  });
}

export async function validarNota(req: IncomingMessage, res: ServerResponse): Promise<void> {
  autenticar(req);
  const { codigo, cantidad } = validar(notaDto, await leerJson(req));
  enviarJson(res, 201, { ok: true, matricula: MATRICULA, codigo, cantidad });
}
