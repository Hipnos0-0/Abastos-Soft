import { URL } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import * as ventasRoutes from './routes/ventas.routes';
import * as reportesRoutes from './routes/reportes.routes';
import * as clientesRoutes from './routes/clientes.routes';
import * as authRoutes from './interface/routes/auth.routes';
import * as sistemaRoutes from './interface/routes/sistema.routes';
import * as recursosRoutes from './interface/routes/recursos.routes';
import * as estadosRoutes from './interface/routes/estados.routes';
import * as notificacionesRoutes from './interface/routes/notificaciones.routes';
import * as trazabilidadRoutes from './interface/routes/trazabilidad.routes';
import * as reportesV1Routes from './interface/routes/reportes.routes';
import * as operacionesRoutes from './interface/routes/operaciones.routes';
import * as docsRoutes from './interface/routes/docs.routes';
import { AppError } from './application/errors';
import { logger } from './middlewares/logger';
import { listaNegraTokens } from './infrastructure/security/ListaNegraTokens';
import * as examenRoutes from './routes/examen.routes';

async function obtenerVentasAsync(): Promise<{ cajas: number; arpias: number; total: number }> {
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return { cajas: 120, arpias: 45, total: 8500 };
}

function calcularVentaBloqueante(): number {
  let total = 0;
  for (let i = 0; i < 500_000_000; i++) {
    total += i % 3;
  }
  return total;
}

/** Cabeceras de seguridad OWASP para todas las respuestas. */
function cabecerasSeguras(res: ServerResponse): void {
  res.removeHeader('X-Powered-By');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
}

/** Rechaza (401) un token de acceso que se revocó al cerrar sesión. */
async function rechazarTokenRevocado(req: IncomingMessage): Promise<void> {
  const cabecera = req.headers.authorization;
  if (cabecera?.startsWith('Bearer ') && (await listaNegraTokens.estaRevocado(cabecera.slice(7)))) {
    throw new AppError(401, 'Token revocado: inicia sesión de nuevo');
  }
}

export async function router(req: IncomingMessage, res: ServerResponse): Promise<void> {
  logger(req, res);
  cabecerasSeguras(res);

  const parsedUrl = new URL(req.url ?? '/', `http://${req.headers.host}`);
  const path = parsedUrl.pathname;
  const method = req.method;

  try {
    // --- Documentación OpenAPI / Swagger UI (e4.2) ---
    if (path.startsWith('/api/docs') && docsRoutes.manejarDocs(req, res, path)) return;

    // --- Seguridad: tokens revocados por logout (e5.1) ---
    if (path.startsWith('/api/v1/')) await rechazarTokenRevocado(req);

    // --- API v1: salud y autenticación (e1.1) ---
    if (path === '/api/v1/health' && method === 'GET') return await sistemaRoutes.health(req, res);
    if (path === '/api/v1/metricas' && method === 'GET')
      return await sistemaRoutes.metricas(req, res);
    if (path === '/api/v1/auth/register' && method === 'POST')
      return await authRoutes.registrar(req, res);
    if (path === '/api/v1/auth/login' && method === 'POST') return await authRoutes.login(req, res);
    if (path === '/api/v1/auth/refresh-token' && method === 'POST')
      return await authRoutes.refreshToken(req, res);
    if (path === '/api/v1/auth/logout' && method === 'POST')
      return await authRoutes.logout(req, res);
    if (path === '/api/v1/auth/me' && method === 'GET') return await authRoutes.me(req, res);
    if (path === '/api/v1/usuarios' && method === 'GET')
      return await authRoutes.listarUsuarios(req, res);
    if (path === '/api/v1/examen-20034474/diagnostico' && method === 'GET')
      return await examenRoutes.diagnostico(req, res);
    if (path === '/api/v1/examen-20034474/validar-nota' && method === 'POST')
      return await examenRoutes.validarNota(req, res);

    // --- API v1: máquina de estados y notificaciones (e3.1) ---
    if (
      path.startsWith('/api/v1/') &&
      ((await estadosRoutes.manejarEstado(req, res, path, method ?? '')) ||
        (await notificacionesRoutes.manejarNotificaciones(
          req,
          res,
          path,
          method ?? '',
          parsedUrl.searchParams,
        )))
    ) {
      return;
    }

    // --- API v1: auditoría, eventos y proyección CQRS (e3.2) ---
    if (
      path.startsWith('/api/v1/') &&
      (await trazabilidadRoutes.manejarTrazabilidad(
        req,
        res,
        path,
        method ?? '',
        parsedUrl.searchParams,
      ))
    ) {
      return;
    }

    // --- API v1: reportes analíticos y exportación (e4.1) ---
    if (
      path.startsWith('/api/v1/reportes/') &&
      (await reportesV1Routes.manejarReportes(req, res, path, method ?? '', parsedUrl.searchParams))
    ) {
      return;
    }

    // --- API v1: operaciones transaccionales (e2.2) ---
    if (
      path.startsWith('/api/v1/') &&
      (await operacionesRoutes.manejarOperacion(req, res, path, method ?? ''))
    ) {
      return;
    }

    // --- API v1: catálogo público de productos (solo lectura) ---
    if (path === '/api/v1/productos' && method === 'GET') {
      return await recursosRoutes.catalogoPublicoProductos(res, parsedUrl.searchParams);
    }

    // --- API v1: entidades de negocio (e1.2) ---
    if (
      path.startsWith('/api/v1/') &&
      (await recursosRoutes.manejarRecurso(req, res, path, method ?? '', parsedUrl.searchParams))
    ) {
      return;
    }

    // --- Rutas anteriores ---
    if (path === '/health' && method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok' }));
      return;
    }

    if (path === '/venta-async' && method === 'GET') {
      const resultado = await obtenerVentasAsync();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(resultado));
      return;
    }

    if (path === '/venta-bloqueante' && method === 'GET') {
      const resultado = calcularVentaBloqueante();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ resultado }));
      return;
    }

    if (path === '/ventas' && method === 'GET') return ventasRoutes.listarVentas(req, res);
    if (path === '/clientes' && method === 'POST')
      return await clientesRoutes.crearCliente(req, res);
    if (path === '/ventas' && method === 'POST') return await ventasRoutes.crearVenta(req, res);
    if (path === '/ventas/importar' && method === 'POST')
      return await ventasRoutes.importarVentasCsv(req, res);
    if (path === '/reportes/ventas/csv' && method === 'GET')
      return await reportesRoutes.exportarVentasCsv(req, res);

    const matchCliente = path.match(/^\/clientes\/(\d+)$/);
    if (matchCliente) {
      const id = matchCliente[1];
      if (method === 'GET') return await clientesRoutes.obtenerCliente(req, res, id);
    }

    const matchLiquidar = path.match(/^\/clientes\/(\d+)\/liquidar$/);
    if (matchLiquidar && method === 'POST') {
      return await clientesRoutes.liquidarCliente(req, res, matchLiquidar[1]);
    }

    const match = path.match(/^\/ventas\/(\d+)$/);
    if (match) {
      const id = match[1];
      if (method === 'GET') return ventasRoutes.obtenerVenta(req, res, id);
      if (method === 'PUT') return await ventasRoutes.actualizarVenta(req, res, id);
      if (method === 'DELETE') return ventasRoutes.eliminarVenta(req, res, id);
    }

    res.writeHead(404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Ruta no encontrada' }));
  } catch (err) {
    if (err instanceof AppError) {
      res.writeHead(err.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: err.message, detalles: err.detalles }));
      return;
    }
    console.error('Error no controlado:', (err as Error).message);
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Error interno del servidor' }));
  }
}
