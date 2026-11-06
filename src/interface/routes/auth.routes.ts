import type { IncomingMessage, ServerResponse } from 'node:http';
import { authService } from '../../composition';
import { enviarJson, leerJson } from '../http/respuestas';
import { loginDto, refreshDto, registroDto, validar } from '../http/dto';
import { autenticar, requerirRol } from '../middlewares/auth';
import { env } from '../../config/env';

export async function registrar(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const datos = validar(registroDto, await leerJson(req));
  const usuario = await authService.registrar(datos);
  enviarJson(res, 201, { usuario: usuario.toPublico() });
}

export async function login(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { email, password } = validar(loginDto, await leerJson(req));
  const sesion = await authService.iniciarSesion(email, password);
  enviarJson(res, 200, { tokenType: 'Bearer', expiresIn: env.jwt.expiresIn, ...sesion });
}

export async function refreshToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { refreshToken: token } = validar(refreshDto, await leerJson(req));
  const sesion = await authService.refrescar(token);
  enviarJson(res, 200, { tokenType: 'Bearer', expiresIn: env.jwt.expiresIn, ...sesion });
}

export async function me(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const actual = autenticar(req);
  const usuario = await authService.perfil(actual.id);
  enviarJson(res, 200, { usuario: usuario.toPublico() });
}

export async function listarUsuarios(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const actual = autenticar(req);
  requerirRol(actual, 'administrador_bodega');
  const usuarios = await authService.listarUsuarios();
  enviarJson(res, 200, { usuarios: usuarios.map((u) => u.toPublico()) });
}
