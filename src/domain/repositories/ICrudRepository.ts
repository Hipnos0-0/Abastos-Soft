export type Orden = 'ASC' | 'DESC';

export type Operador = '=' | 'ILIKE' | '>=' | '<=';

export interface Filtro {
  propiedad: string;
  operador: Operador;
  valor: string | number;
}

export interface ConsultaLista {
  saltar: number;
  tomar: number;
  filtros: Filtro[];
  ordenarPor: string;
  orden: Orden;
}

export interface ICrudRepository<T> {
  listar(consulta: ConsultaLista): Promise<[T[], number]>;
  buscarPorId(id: number): Promise<T | null>;
  crear(datos: Partial<T>): Promise<T>;
  actualizar(id: number, datos: Partial<T>): Promise<void>;
  eliminar(id: number): Promise<void>;
}
