import { randomInt } from 'node:crypto';
import { api } from './app';
import { conToken } from './usuarios';

export interface Lote {
  id: number;
  cantidadCajas: number;
}

export interface EntradaCreada {
  id: number;
  productorId: number;
  estado: string;
  lotes: Lote[];
}

let contador = 0;

export function rfcUnico(): string {
  contador += 1;
  const digitos = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const sufijo = randomInt(0, 4096).toString(16).toUpperCase().padStart(3, '0');
  return `TST${digitos}${sufijo}`;
}

export async function crearProductor(token: string): Promise<number> {
  const r = await api()
    .post('/api/v1/productores')
    .set(conToken(token))
    .send({ nombre: `Productor de prueba ${contador}`, rfc: rfcUnico() });
  if (r.status !== 201) throw new Error(`No se pudo crear el productor: ${r.status} ${r.text}`);
  return (r.body as { id: number }).id;
}

export async function crearProducto(token: string): Promise<number> {
  contador += 1;
  const r = await api()
    .post('/api/v1/productoagricolas')
    .set(conToken(token))
    .send({
      nombre: `Producto de prueba ${contador}-${randomInt(0, 1_000_000)}`,
      categoria: 'fruta',
      unidad: 'caja',
    });
  if (r.status !== 201) throw new Error(`No se pudo crear el producto: ${r.status} ${r.text}`);
  return (r.body as { id: number }).id;
}

/** Registra una entrada con un lote (por la operación transaccional) y devuelve lo creado. */
export async function crearEntradaConLote(
  token: string,
  productorId: number,
  productoId: number,
  cantidadCajas: number,
  precioUnitario: number | null = 100,
  pesoKg: number | null = null,
): Promise<EntradaCreada> {
  const r = await api()
    .post('/api/v1/entradas')
    .set(conToken(token))
    .send({ productorId, lotes: [{ productoId, cantidadCajas, precioUnitario, pesoKg }] });
  if (r.status !== 201) throw new Error(`No se pudo crear la entrada: ${r.status} ${r.text}`);
  return r.body as EntradaCreada;
}
