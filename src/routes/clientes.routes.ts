import type { IncomingMessage, ServerResponse } from 'node:http';
import { parseBody } from '../utils/parseBody';
import { registrarClienteUseCase, clienteRepository } from '../composition';

interface NuevoClienteInput {
  nombre: string;
  limiteCreditoPesos: number;
  plazoDias: number;
}

function enviarError(res: ServerResponse, codigo: number, mensaje: string): void {
  res.writeHead(codigo, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: mensaje }));
}

export async function crearCliente(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const body = await parseBody<NuevoClienteInput>(req);

  if (!body.nombre || !body.limiteCreditoPesos || !body.plazoDias) {
    return enviarError(res, 400, 'Faltan campos: nombre, limiteCreditoPesos, plazoDias');
  }

  try {
    const cliente = await registrarClienteUseCase.ejecutar(body);
    res.writeHead(201, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(cliente.toJSON()));
  } catch (err) {
    enviarError(res, 400, (err as Error).message);
  }
}

export async function obtenerCliente(_req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const cliente = await clienteRepository.buscarPorId(Number(id));
  if (!cliente) return enviarError(res, 404, 'Cliente no encontrado');
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(cliente.toJSON()));
}

export async function liquidarCliente(_req: IncomingMessage, res: ServerResponse, id: string): Promise<void> {
  const cliente = await clienteRepository.buscarPorId(Number(id));
  if (!cliente) return enviarError(res, 404, 'Cliente no encontrado');

  cliente.liquidarSaldo();
  await clienteRepository.guardar(cliente);

  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(cliente.toJSON()));
}