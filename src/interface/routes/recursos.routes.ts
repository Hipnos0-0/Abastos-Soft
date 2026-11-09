import type { IncomingMessage, ServerResponse } from 'node:http';
import type { z } from 'zod';
import type { Rol } from '../../domain/Rol';
import type { CrudService, Pagina } from '../../application/services/CrudService';
import { AppError } from '../../application/errors';
import { enviarJson, leerJson } from '../http/respuestas';
import { validar } from '../http/dto';
import {
  entradaDto,
  liquidacionActualizarDto,
  liquidacionCrearDto,
  paginacionDto,
  productoAgricolaDto,
  productorDto,
  tarimaLoteDto,
  ventaActualizarDto,
  ventaCrearDto,
} from '../http/dto-negocio';
import { autenticar, requerirRol } from '../middlewares/auth';
import {
  entradaService,
  liquidacionService,
  productoService,
  productorService,
  tarimaLoteService,
  ventaService,
} from '../../composition';

interface Recurso {
  ruta: string;
  lectura: Rol[];
  escritura: Rol[];
  listar(page: number, limit: number): Promise<Pagina<unknown>>;
  obtener(id: number): Promise<unknown>;
  crear(cuerpo: unknown): Promise<unknown>;
  actualizar(id: number, cuerpo: unknown): Promise<unknown>;
  eliminar(id: number): Promise<void>;
}

interface Definicion<T extends { id: number }> {
  ruta: string;
  servicio: CrudService<T>;
  crearDto: z.ZodType<Partial<T>>;
  actualizarDto: z.ZodType<Partial<T>>;
  lectura: Rol[];
  escritura: Rol[];
}

function definir<T extends { id: number }>(d: Definicion<T>): Recurso {
  return {
    ruta: d.ruta,
    lectura: d.lectura,
    escritura: d.escritura,
    listar: (page, limit) => d.servicio.listar(page, limit),
    obtener: (id) => d.servicio.obtener(id),
    crear: (cuerpo) => d.servicio.crear(validar(d.crearDto, cuerpo)),
    actualizar: (id, cuerpo) => d.servicio.actualizar(id, validar(d.actualizarDto, cuerpo)),
    eliminar: (id) => d.servicio.eliminar(id),
  };
}

const ADMIN: Rol = 'administrador_bodega';
const CAJERO: Rol = 'cajero_bascula';
const ANDEN: Rol = 'encargado_anden';
const PRODUCTOR: Rol = 'productor';

/** Las rutas son exactamente las que pide el smoke test de e1.2. */
const RECURSOS: Recurso[] = [
  definir({
    ruta: 'productores',
    servicio: productorService,
    crearDto: productorDto,
    actualizarDto: productorDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN],
  }),
  definir({
    ruta: 'productoagricolas',
    servicio: productoService,
    crearDto: productoAgricolaDto,
    actualizarDto: productoAgricolaDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN, PRODUCTOR],
    escritura: [ADMIN],
  }),
  definir({
    ruta: 'entradaconsignaciones',
    servicio: entradaService,
    crearDto: entradaDto,
    actualizarDto: entradaDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN, ANDEN],
  }),
  definir({
    ruta: 'tarimalotes',
    servicio: tarimaLoteService,
    crearDto: tarimaLoteDto,
    actualizarDto: tarimaLoteDto.partial(),
    lectura: [ADMIN, CAJERO, ANDEN],
    escritura: [ADMIN, ANDEN],
  }),
  definir({
    ruta: 'ventamayoreos',
    servicio: ventaService,
    crearDto: ventaCrearDto,
    actualizarDto: ventaActualizarDto,
    lectura: [ADMIN, CAJERO],
    escritura: [ADMIN, CAJERO],
  }),
  definir({
    ruta: 'liquidacionproductores',
    servicio: liquidacionService,
    crearDto: liquidacionCrearDto,
    actualizarDto: liquidacionActualizarDto,
    lectura: [ADMIN],
    escritura: [ADMIN],
  }),
];

const POR_RUTA = new Map(RECURSOS.map((r) => [r.ruta, r]));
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
      const { page, limit } = validar(paginacionDto, Object.fromEntries(consulta));
      enviarJson(res, 200, await recurso.listar(page, limit));
    } else {
      enviarJson(res, 201, await recurso.crear(await leerJson(req)));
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
