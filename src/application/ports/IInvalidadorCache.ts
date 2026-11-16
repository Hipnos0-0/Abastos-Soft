/** Permite que los casos de uso transaccionales descarten la caché de lectura de un recurso. */
export interface IInvalidadorCache {
  invalidar(recursos: string[]): Promise<void>;
}
