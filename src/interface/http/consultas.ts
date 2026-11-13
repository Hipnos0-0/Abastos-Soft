import { AppError } from '../../application/errors';
import type { Filtro, Orden } from '../../domain/repositories/ICrudRepository';
import type { ConsultaPaginada } from '../../application/services/CrudService';
import { paginacionDto } from './dto-negocio';
import { validar } from './dto';

type TipoFiltro = 'entero' | 'texto' | 'texto-parcial' | 'rfc' | 'fecha-desde' | 'fecha-hasta';

export interface DefFiltro {
  param: string;
  propiedad: string;
  tipo: TipoFiltro;
}

export interface DefConsulta {
  filtros: DefFiltro[];
  ordenables: string[];
}

const ID_MAXIMO = 2_147_483_647;

function convertir(f: DefFiltro, valor: string): Filtro {
  switch (f.tipo) {
    case 'entero': {
      const n = Number(valor);
      if (!Number.isInteger(n) || n < 0 || n > ID_MAXIMO) {
        throw new AppError(400, `El filtro '${f.param}' debe ser un entero válido`);
      }
      return { propiedad: f.propiedad, operador: '=', valor: n };
    }
    case 'rfc':
      return { propiedad: f.propiedad, operador: '=', valor: valor.trim().toUpperCase() };
    case 'texto':
      return { propiedad: f.propiedad, operador: '=', valor: valor.trim() };
    case 'texto-parcial':
      return { propiedad: f.propiedad, operador: 'ILIKE', valor: valor.trim() };
    case 'fecha-desde':
    case 'fecha-hasta': {
      if (Number.isNaN(Date.parse(valor))) {
        throw new AppError(400, `El filtro '${f.param}' debe ser una fecha válida (AAAA-MM-DD)`);
      }
      return { propiedad: f.propiedad, operador: f.tipo === 'fecha-desde' ? '>=' : '<=', valor };
    }
  }
}

export function construirConsulta(def: DefConsulta, params: URLSearchParams): ConsultaPaginada {
  const { page, limit } = validar(paginacionDto, Object.fromEntries(params));

  const ordenarPor = params.get('sortBy') ?? 'id';
  if (!def.ordenables.includes(ordenarPor)) {
    throw new AppError(400, `sortBy inválido. Opciones: ${def.ordenables.join(', ')}`);
  }
  const ordenTexto = (params.get('order') ?? 'ASC').toUpperCase();
  if (ordenTexto !== 'ASC' && ordenTexto !== 'DESC') {
    throw new AppError(400, 'order inválido. Opciones: ASC, DESC');
  }
  const orden: Orden = ordenTexto;

  const filtros: Filtro[] = [];
  for (const f of def.filtros) {
    const valor = params.get(f.param);
    if (valor !== null && valor.trim() !== '') filtros.push(convertir(f, valor));
  }

  return { page, limit, filtros, ordenarPor, orden };
}
