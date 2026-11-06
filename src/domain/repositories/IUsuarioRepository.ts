import type { Usuario } from '../entities/Usuario';
import type { Rol } from '../Rol';

export interface NuevoUsuario {
  nombre: string;
  email: string;
  passwordHash: string;
  rol: Rol;
}

export interface IUsuarioRepository {
  crear(datos: NuevoUsuario): Promise<Usuario>;
  buscarPorEmail(email: string): Promise<Usuario | null>;
  buscarPorId(id: number): Promise<Usuario | null>;
  listar(): Promise<Usuario[]>;
}
