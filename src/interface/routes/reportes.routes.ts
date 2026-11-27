import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { enviarJson } from '../http/respuestas';
import { validar } from '../http/dto';
import { autenticar, requerirRol } from '../middlewares/auth';
import { reportesService } from '../../composition';
import type { FiltroReporte, TipoReporte } from '../../domain/entities/Reportes';

const fecha = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Debe tener el formato AAAA-MM-DD')
  .refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)), 'Debe ser una fecha válida');
const identificador = z.coerce.number().int().positive().max(2_147_483_647);

const filtroBase = {
  desde: fecha.optional(),
  hasta: fecha.optional(),
  productor: identificador.optional(),
  producto: identificador.optional(),
};

const ordenDeFechas = (v: { desde?: string; hasta?: string }): boolean =>
  !v.desde || !v.hasta || v.desde <= v.hasta;
const MENSAJE_ORDEN = { message: "'desde' no puede ser posterior a 'hasta'", path: ['desde'] };

const filtroDto = z.object(filtroBase).refine(ordenDeFechas, MENSAJE_ORDEN);

const analiticaBase = {
  ...filtroBase,
  agruparPor: z.enum(['dia', 'semana', 'mes']).default('dia'),
  proyeccion: z.coerce.number().int().min(0).max(30).default(7),
};
const analiticaDto = z.object(analiticaBase).refine(ordenDeFechas, MENSAJE_ORDEN);

const exportacionDto = z
  .object({
    ...analiticaBase,
    reporte: z.enum(['completo', 'balance', 'balance-bodega', 'analitica']).default('completo'),
  })
  .refine(ordenDeFechas, MENSAJE_ORDEN);

const ADMIN = 'administrador_bodega';
const CAJERO = 'cajero_bascula';

const RUTAS = [
  '/api/v1/reportes/analitica',
  '/api/v1/reportes/balance',
  '/api/v1/reportes/balance-bodega',
  '/api/v1/reportes/exportar/excel',
  '/api/v1/reportes/exportar/pdf',
];

function aFiltro(v: {
  desde?: string;
  hasta?: string;
  productor?: number;
  producto?: number;
}): FiltroReporte {
  return {
    ...(v.desde ? { desde: v.desde } : {}),
    ...(v.hasta ? { hasta: v.hasta } : {}),
    ...(v.productor ? { productorId: v.productor } : {}),
    ...(v.producto ? { productoId: v.producto } : {}),
  };
}

/**
 * Reportes analíticos (e4.1). Todo es de solo lectura:
 *   GET /api/v1/reportes/analitica            estadística y proyección (Worker Threads) — admin, báscula
 *   GET /api/v1/reportes/balance              balance de ventas, inventario y liquidaciones — admin, báscula
 *   GET /api/v1/reportes/balance-bodega       rendimiento de la bodega por productor y producto — admin
 *   GET /api/v1/reportes/exportar/excel|pdf   exportación del reporte (generada en Worker Threads) — admin
 * Filtros: desde, hasta (AAAA-MM-DD), productor, producto.
 */
export async function manejarReportes(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
  params: URLSearchParams,
): Promise<boolean> {
  if (!RUTAS.includes(path)) return false;

  const usuario = autenticar(req); // 401
  const soloAdmin = path !== '/api/v1/reportes/analitica' && path !== '/api/v1/reportes/balance';
  requerirRol(usuario, ...(soloAdmin ? ([ADMIN] as const) : ([ADMIN, CAJERO] as const))); // 403

  if (metodo !== 'GET') {
    res.setHeader('Allow', 'GET');
    enviarJson(res, 405, { error: 'Método no permitido: los reportes son de solo lectura' });
    return true;
  }

  const consulta = Object.fromEntries(params.entries());

  if (path === '/api/v1/reportes/balance') {
    enviarJson(res, 200, await reportesService.balance(aFiltro(validar(filtroDto, consulta))));
  } else if (path === '/api/v1/reportes/balance-bodega') {
    enviarJson(
      res,
      200,
      await reportesService.balanceBodega(aFiltro(validar(filtroDto, consulta))),
    );
  } else if (path === '/api/v1/reportes/analitica') {
    const v = validar(analiticaDto, consulta);
    enviarJson(
      res,
      200,
      await reportesService.analitica({
        filtro: aFiltro(v),
        agruparPor: v.agruparPor,
        periodosProyeccion: v.proyeccion,
      }),
    );
  } else {
    const v = validar(exportacionDto, consulta);
    const formato = path.endsWith('/excel') ? 'excel' : 'pdf';
    const archivo = await reportesService.exportar(formato, v.reporte as TipoReporte, {
      filtro: aFiltro(v),
      agruparPor: v.agruparPor,
      periodosProyeccion: v.proyeccion,
    });
    res.writeHead(200, {
      'Content-Type': archivo.tipoMime,
      'Content-Disposition': `attachment; filename="${archivo.nombre}"`,
      'Content-Length': archivo.contenido.length,
      'Cache-Control': 'no-store',
    });
    res.end(archivo.contenido);
  }
  return true;
}
