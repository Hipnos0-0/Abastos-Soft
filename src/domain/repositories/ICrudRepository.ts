export interface ICrudRepository<T> {
  listar(saltar: number, tomar: number): Promise<[T[], number]>;
  buscarPorId(id: number): Promise<T | null>;
  crear(datos: Partial<T>): Promise<T>;
  actualizar(id: number, datos: Partial<T>): Promise<void>;
  eliminar(id: number): Promise<void>;
}
