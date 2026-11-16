import { AppError } from '../../application/errors';

/** Traduce los errores de PostgreSQL a errores HTTP del dominio. Lo que no reconoce, lo relanza igual. */
export function traducirErrorPostgres(err: unknown): never {
  const codigo =
    typeof err === 'object' && err !== null && 'driverError' in err
      ? (err.driverError as { code?: string } | undefined)?.code
      : undefined;
  if (codigo === '23505') throw new AppError(409, 'Ya existe un registro con ese valor único');
  if (codigo === '23503') throw new AppError(422, 'Referencia a un registro que no existe');
  if (codigo === '23514') throw new AppError(422, 'Un valor no cumple las reglas de integridad');
  if (codigo === '22P02' || codigo === '22003')
    throw new AppError(400, 'Valor con formato inválido');
  if (codigo === '40001' || codigo === '40P01') {
    throw new AppError(409, 'Conflicto de concurrencia: vuelve a intentar la operación');
  }
  throw err;
}
