import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import type { Rol } from '../../domain/Rol';
import type { ConsultaPaginada, CrudService, Pagina } from '../../application/services/CrudService';
import { AppError } from '../../application/errors';
import { enviarJson, leerJson } from '../http/respuestas';
import { validar } from '../http/dto';
import { construirConsulta, type DefConsulta } from '../http/consultas';
import {
  entradaDto,
  liquidacionActualizarDto,
  liquidacionCrearDto,
  productoAgricolaDto,
  productorDto,
  tarimaLoteDto,
  ventaActualizarDto,
  ventaCrearDto,
} from '../http/dto-negocio';
import { ipDe } from '../http/cliente';
import type { ContextoActor } from '../../domain/entities/Trazabilidad';
import { autenticar, requerirRol } from '../middlewares/auth';
import { ventaOperacionDto } from '../http/dto-operaciones';
import {
  entradaService,
  liquidacionService,
  operacionesService,
  productoService,
  productorService,
  tarimaLoteService,
  ventaService,
} from '../../composition';

interface Recurso {
  ruta: string;
  alias: string[];
  consulta: DefConsulta;
  lectura: Rol[];
  escritura: Rol[];
  crearDto: z.ZodType;
  actualizarDto: z.ZodType;
  listar(consulta: ConsultaPaginada): Promise<Pagina<unknown>>;
  obtener(id: number): Promise<unknown>;
  crear(cuerpo: unknown, ctx: ContextoActor): Promise<unknown>;
  actualizar(id: number, cuerpo: unknown): Promise<unknown>;
  eliminar(id: number): Promise<void>;
}

interface Definicion<T extends { id: number }> {
  ruta: string;
  alias?: string[];
  consulta: DefConsulta;
  servicio: CrudService<T>;
  crearDto: z.ZodType<Partial<T>>;
  actualizarDto: z.ZodType<Partial<T>>;
  /** Reemplaza la creación genérica (por ejemplo, por una operación transaccional). */
  crear?: (cuerpo: unknown, ctx: ContextoActor) => Promise<unknown>;
  /** Esquema del cuerpo que realmente acepta `crear` (para la documentación OpenAPI). */
  cuerpoDocumentado?: z.ZodType;
  lectura: Rol[];
  escritura: Rol[];
}

function definir<T extends { id: number }>(d: Definicion<T>): Recurso {
  return {
    ruta: d.ruta,
    alias: d.alias ?? [],
    consulta: d.consulta,
    lectura: d.lectura,
    escritura: d.escritura,
    crearDto: d.cuerpoDocumentado ?? d.crearDto,
    actualizarDto: d.actualizarDto,
    listar: (consulta) => d.servicio.listar(consulta),
    obtener: (id) => d.servicio.obtener(id),
    crear: d.crear ?? ((cuerpo) => d.servicio.crear(validar(d.crearDto, cuerpo))),
    actualizar: (id, cuerpo) => d.servicio.actualizar(id, validar(d.actualizarDto, cuerpo)),
    eliminar: (id) => d.servicio.eliminar(id),
  };
}

const ADMIN: Rol = 'administrador_bodega';
const CAJERO: Rol = 'cajero_bascula';
const ANDEN: Rol = 'encargado_anden';
const PRODUCTOR: Rol = 'productor';

/** Las rutas son exactamente las que pide el smoke test (e1.2 y e2.1). */
const RECURSOS: Recurso[] = [
  definir({
    ruta: 'productores',
    consulta: {
      filtros: [
        { param: 'rfc', propiedad: 'rfc', tipo: 'rfc' },
        { param: 'nombre', propiedad: 'nombre', tipo: 'texto-parcial' },
      ],
      ordenables: ['id', 'nombre', 'rfc', 'creadoEn'],
    },
    servicio: productorService,
    crearDto: productorDto,
    actualizarDto: productorDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN],
  }),
  definir({
    ruta: 'productoagricolas',
    consulta: {
      filtros: [
        { param: 'nombre', propiedad: 'nombre', tipo: 'texto-parcial' },
        { param: 'categoria', propiedad: 'categoria', tipo: 'texto' },
        { param: 'unidad', propiedad: 'unidad', tipo: 'texto' },
      ],
      ordenables: ['id', 'nombre', 'categoria', 'creadoEn'],
    },
    servicio: productoService,
    crearDto: productoAgricolaDto,
    actualizarDto: productoAgricolaDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN, PRODUCTOR],
    escritura: [ADMIN],
  }),
  definir({
    ruta: 'entradaconsignaciones',
    consulta: {
      filtros: [
        { param: 'productor', propiedad: 'productorId', tipo: 'entero' },
        { param: 'estado', propiedad: 'estado', tipo: 'texto' },
        { param: 'desde', propiedad: 'fecha', tipo: 'fecha-desde' },
        { param: 'hasta', propiedad: 'fecha', tipo: 'fecha-hasta' },
      ],
      ordenables: ['id', 'fecha', 'estado', 'creadoEn'],
    },
    servicio: entradaService,
    crearDto: entradaDto,
    actualizarDto: entradaDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN, ANDEN],
  }),
  definir({
    ruta: 'tarimalotes',
    alias: ['lotes'],
    consulta: {
      filtros: [
        { param: 'producto', propiedad: 'productoId', tipo: 'entero' },
        { param: 'productor', propiedad: 'productorId', tipo: 'entero' },
        { param: 'entrada', propiedad: 'entradaId', tipo: 'entero' },
        { param: 'frescura', propiedad: 'frescura', tipo: 'entero' },
      ],
      ordenables: ['id', 'frescura', 'cantidadCajas', 'precioUnitario', 'creadoEn'],
    },
    servicio: tarimaLoteService,
    crearDto: tarimaLoteDto,
    actualizarDto: tarimaLoteDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN, ANDEN],
  }),
  definir({
    ruta: 'ventamayoreos',
    consulta: {
      filtros: [
        { param: 'tipoPago', propiedad: 'tipoPago', tipo: 'texto' },
        { param: 'lote', propiedad: 'tarimaLoteId', tipo: 'entero' },
        { param: 'cliente', propiedad: 'clienteNombre', tipo: 'texto-parcial' },
        { param: 'desde', propiedad: 'fecha', tipo: 'fecha-desde' },
        { param: 'hasta', propiedad: 'fecha', tipo: 'fecha-hasta' },
      ],
      ordenables: ['id', 'fecha', 'total', 'creadoEn'],
    },
    servicio: ventaService,
    crearDto: ventaCrearDto,
    // Vender siempre pasa por la operación transaccional: así no se puede vender más de lo que hay.
    crear: (cuerpo, ctx) =>
      operacionesService.registrarVenta(validar(ventaOperacionDto, cuerpo), ctx),
    cuerpoDocumentado: ventaOperacionDto,
    actualizarDto: ventaActualizarDto,
    lectura: [ADMIN, CAJERO],
    escritura: [ADMIN, CAJERO],
  }),
  definir({
    ruta: 'liquidacionproductores',
    consulta: {
      filtros: [
        { param: 'productor', propiedad: 'productorId', tipo: 'entero' },
        { param: 'entrada', propiedad: 'entradaId', tipo: 'entero' },
        { param: 'desde', propiedad: 'fecha', tipo: 'fecha-desde' },
        { param: 'hasta', propiedad: 'fecha', tipo: 'fecha-hasta' },
      ],
      ordenables: ['id', 'fecha', 'totalNeto', 'creadoEn'],
    },
    servicio: liquidacionService,
    crearDto: liquidacionCrearDto,
    actualizarDto: liquidacionActualizarDto,
    lectura: [ADMIN],
    escritura: [ADMIN],
  }),
];

/** Descripción de los recursos CRUD para generar la documentación OpenAPI (e4.2). */
export interface RecursoDocumentado {
  ruta: string;
  alias: string[];
  consulta: DefConsulta;
  lectura: Rol[];
  escritura: Rol[];
  crearDto: z.ZodType;
  actualizarDto: z.ZodType;
}

export function describirRecursos(): RecursoDocumentado[] {
  return RECURSOS.map(({ ruta, alias, consulta, lectura, escritura, crearDto, actualizarDto }) => ({
    ruta,
    alias,
    consulta,
    lectura,
    escritura,
    crearDto,
    actualizarDto,
  }));
}

const POR_RUTA = new Map(
  RECURSOS.flatMap((r) => [r.ruta, ...r.alias].map((nombre): [string, Recurso] => [nombre, r])),
);
const PATRON = /^\/api\/v1\/([a-z]+)(?:\/(\d+))?$/;
const ID_MAXIMO = 2_147_483_647;

/** Devuelve true si la petición correspondía a un recurso CRUD y ya fue respondida. */
export async function manejarRecurso(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
  consulta: URLSearchParams,
): Promise<boolean> {
  const coincidencia = PATRON.exec(path);
  const recurso = coincidencia ? POR_RUTA.get(coincidencia[1]) : undefined;
  if (!coincidencia || !recurso) return false;

  const idTexto = coincidencia[2];
  const permitido = idTexto === undefined ? ['GET', 'POST'] : ['GET', 'PATCH', 'DELETE'];
  if (!permitido.includes(metodo)) return false;

  const usuario = autenticar(req); // 401
  requerirRol(
    usuario,
    ...(metodo === 'GET' ? recurso.lectura : metodo === 'DELETE' ? [ADMIN] : recurso.escritura),
  ); // 403

  if (idTexto === undefined) {
    if (metodo === 'GET') {
      enviarJson(res, 200, await recurso.listar(construirConsulta(recurso.consulta, consulta)));
    } else {
      const ctx: ContextoActor = { actorId: usuario.id, ip: ipDe(req) };
      enviarJson(res, 201, await recurso.crear(await leerJson(req), ctx));
    }
    return true;
  }

  const id = Number(idTexto);
  if (id > ID_MAXIMO) throw new AppError(404, 'Recurso no encontrado');

  if (metodo === 'GET') {
    enviarJson(res, 200, await recurso.obtener(id));
  } else if (metodo === 'PATCH') {
    enviarJson(res, 200, await recurso.actualizar(id, await leerJson(req)));
  } else {
    await recurso.eliminar(id);
    res.writeHead(204);
    res.end();
  }
  return true;
}

/**
 * Catálogo público de productos (solo lectura, sin autenticación): expone únicamente el catálogo
 * de productos agrícolas paginado para consulta de precios de referencia y disponibilidad.
 */
export async function catalogoPublicoProductos(
  res: ServerResponse,
  consulta: URLSearchParams,
): Promise<void> {
  const recurso = POR_RUTA.get('productoagricolas');
  if (!recurso) throw new AppError(404, 'Recurso no encontrado');
  enviarJson(res, 200, await recurso.listar(construirConsulta(recurso.consulta, consulta)));
}
