import type { IncomingMessage, ServerResponse } from 'node:http';
import { z } from 'zod';
import { ESTADOS_ENTRADA, type EstadoEntrada } from '../../domain/entities/Negocio';
import { ROLES_POR_DESTINO, RUTA_A_ESTADO } from '../../domain/maquinaEstados';
import { enviarJson, leerJson } from '../http/respuestas';
import { validar } from '../http/dto';
import { ipDe } from '../http/cliente';
import { autenticar, requerirRol } from '../middlewares/auth';
import { estadoEntradaService } from '../../composition';

const ID_MAXIMO = 2_147_483_647;
const SEGMENTOS = ['estado', ...Object.keys(RUTA_A_ESTADO)].join('|');
const RUTA = new RegExp(`^/api/v1/entradaconsignaciones/(\\d+)/(${SEGMENTOS})$`);

const estadoDto = z.strictObject({ estado: z.enum(ESTADOS_ENTRADA) });

/**
 * Transiciones de la máquina de estados (e3.1):
 *   PATCH /api/v1/entradaconsignaciones/:id/estado               cuerpo { "estado": "..." }
 *   PATCH /api/v1/entradaconsignaciones/:id/<en_anden | pesada_aprobada | en_venta_bodega |
 *                                            vendida_total | liquidada_productor>
 * Devuelve true si la petición era de este módulo y ya fue respondida.
 */
export async function manejarEstado(
  req: IncomingMessage,
  res: ServerResponse,
  path: string,
  metodo: string,
): Promise<boolean> {
  const coincidencia = RUTA.exec(path);
  if (!coincidencia || metodo !== 'PATCH') return false;

  const usuario = autenticar(req); // 401
  const cuerpo = await leerJson(req); // 400 si el JSON es inválido

  const [, idTexto, segmento] = coincidencia as unknown as [string, string, string];
  const destino: EstadoEntrada =
    segmento === 'estado' ? validar(estadoDto, cuerpo).estado : RUTA_A_ESTADO[segmento]!; // 400
  requerirRol(usuario, ...ROLES_POR_DESTINO[destino]); // 403

  const id = Number(idTexto);
  if (id > ID_MAXIMO) {
    enviarJson(res, 404, { error: 'Entrada no encontrada' });
    return true;
  }
  enviarJson(
    res,
    200,
    await estadoEntradaService.cambiarEstado(id, destino, usuario.id, ipDe(req)),
  ); // 404, 422
  return true;
}
