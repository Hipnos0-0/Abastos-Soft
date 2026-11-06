import { PostgresClient } from '../database/PostgresClient';
import { Usuario } from '../../domain/entities/Usuario';
import { esRol } from '../../domain/Rol';
import type {
  IUsuarioRepository,
  NuevoUsuario,
} from '../../domain/repositories/IUsuarioRepository';
import { AppError } from '../../application/errors';

type FilaUsuario = {
  id: number;
  nombre: string;
  email: string;
  password_hash: string;
  rol: string;
  activo: boolean;
  creado_en: Date;
};

export class UsuarioRepositoryPostgres implements IUsuarioRepository {
  async crear(datos: NuevoUsuario): Promise<Usuario> {
    try {
      const { rows } = await PostgresClient.obtener().query<FilaUsuario>(
        `INSERT INTO usuarios (nombre, email, password_hash, rol)
         VALUES ($1, $2, $3, $4) RETURNING *`,
        [datos.nombre, datos.email, datos.passwordHash, datos.rol],
      );
      return this.aEntidad(rows[0]);
    } catch (err) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === '23505') {
        throw new AppError(409, 'El correo ya está registrado');
      }
      throw err;
    }
  }

  async buscarPorEmail(email: string): Promise<Usuario | null> {
    const { rows } = await PostgresClient.obtener().query<FilaUsuario>(
      'SELECT * FROM usuarios WHERE email = $1',
      [email],
    );
    return rows[0] ? this.aEntidad(rows[0]) : null;
  }

  async buscarPorId(id: number): Promise<Usuario | null> {
    const { rows } = await PostgresClient.obtener().query<FilaUsuario>(
      'SELECT * FROM usuarios WHERE id = $1',
      [id],
    );
    return rows[0] ? this.aEntidad(rows[0]) : null;
  }

  async listar(): Promise<Usuario[]> {
    const { rows } = await PostgresClient.obtener().query<FilaUsuario>(
      'SELECT * FROM usuarios ORDER BY id',
    );
    return rows.map((f) => this.aEntidad(f));
  }

  private aEntidad(f: FilaUsuario): Usuario {
    if (!esRol(f.rol)) throw new Error(`Rol desconocido en BD: ${f.rol}`);
    return new Usuario(f.id, f.nombre, f.email, f.password_hash, f.rol, f.activo, f.creado_en);
  }
}
