import type {
  FiltroAuditoria,
  FiltroEventos,
  FiltroProyeccion,
  IProyeccion,
  ITrazabilidadLectura,
  Paginacion,
} from '../ports/ITrazabilidad';
import type {
  AuditLog,
  EventoDominio,
  ProyeccionEntrada,
} from '../../domain/entities/Trazabilidad';

export interface PaginaConsulta<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

function pagina<T>(r: { data: T[]; total: number }, p: Paginacion): PaginaConsulta<T> {
  return {
    data: r.data,
    page: p.page,
    limit: p.limit,
    total: r.total,
    totalPages: Math.ceil(r.total / p.limit),
  };
}

/**
 * Lado de CONSULTAS (CQRS): solo lee. Las escrituras pasan por OperacionesService y
 * EstadoEntradaService; esto lee la bitácora, los eventos y la proyección ya calculada.
 */
export class ConsultasService {
  constructor(
    private readonly trazabilidad: ITrazabilidadLectura,
    private readonly proyeccion: IProyeccion,
  ) {}

  async auditoria(f: FiltroAuditoria, p: Paginacion): Promise<PaginaConsulta<AuditLog>> {
    return pagina(await this.trazabilidad.listarAuditoria(f, p), p);
  }

  async eventos(f: FiltroEventos, p: Paginacion): Promise<PaginaConsulta<EventoDominio>> {
    return pagina(await this.trazabilidad.listarEventos(f, p), p);
  }

  async entradas(f: FiltroProyeccion, p: Paginacion): Promise<PaginaConsulta<ProyeccionEntrada>> {
    return pagina(await this.proyeccion.listar(f, p), p);
  }
}
