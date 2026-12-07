import type { IncomingMessage, ServerResponse } from 'node:http';
import { authService } from '../../composition';
import { enviarJson, leerJson } from '../http/respuestas';
import { loginDto, logoutDto, refreshDto, registroDto, validar } from '../http/dto';
import { autenticar, requerirRol } from '../middlewares/auth';
import { env } from '../../config/env';
import { AppError } from '../../application/errors';
import { limitadorLogin } from '../../infrastructure/security/LimitadorLogin';
import { ipDe } from '../http/cliente';
import { listaNegraTokens } from '../../infrastructure/security/ListaNegraTokens';

export async function registrar(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const datos = validar(registroDto, await leerJson(req));
  const usuario = await authService.registrar(datos);
  enviarJson(res, 201, { usuario: usuario.toPublico() });
}

export async function login(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { email, password } = validar(loginDto, await leerJson(req));
  const ip = ipDe(req);

  const bloqueo = await limitadorLogin.revisar(ip, email);
  if (bloqueo.bloqueado) {
    res.setHeader('Retry-After', String(bloqueo.reintentarEnSegundos));
    throw new AppError(429, 'Demasiados intentos de inicio de sesión. Intenta más tarde.', {
      reintentarEnSegundos: bloqueo.reintentarEnSegundos,
    });
  }

  try {
    const sesion = await authService.iniciarSesion(email, password);
    await limitadorLogin.limpiar(ip, email);
    enviarJson(res, 200, { tokenType: 'Bearer', expiresIn: env.jwt.expiresIn, ...sesion });
  } catch (err) {
    if (err instanceof AppError && err.status === 401)
      await limitadorLogin.registrarFallo(ip, email);
    throw err;
  }
}

export async function refreshToken(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const { refreshToken: token } = validar(refreshDto, await leerJson(req));
  if (await listaNegraTokens.estaRevocado(token)) {
    throw new AppError(401, 'Refresh token revocado');
  }
  const sesion = await authService.refrescar(token);
  // Rotación: cada refresh token sirve una sola vez; el anterior queda revocado.
  await listaNegraTokens.revocar(token);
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

/** Cierra la sesión: el token de acceso (y el de renovación, si se envía) quedan revocados. */
export async function logout(req: IncomingMessage, res: ServerResponse): Promise<void> {
  autenticar(req); // 401 si el token falta o no es válido
  const { refreshToken } = validar(logoutDto, await leerJson(req));
  const acceso = (req.headers.authorization ?? '').slice(7);
  const revocados = await Promise.all([
    listaNegraTokens.revocar(acceso),
    ...(refreshToken ? [listaNegraTokens.revocar(refreshToken)] : []),
  ]);
  if (revocados.includes(false)) {
    throw new AppError(503, 'No se pudo revocar el token. Intenta de nuevo.');
  }
  enviarJson(res, 200, { mensaje: 'Sesión cerrada' });
}
