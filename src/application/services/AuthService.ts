import type { IUsuarioRepository } from '../../domain/repositories/IUsuarioRepository';
import type { IPasswordHasher } from '../ports/IPasswordHasher';
import type { ITokenService } from '../ports/ITokenService';
import type { Usuario } from '../../domain/entities/Usuario';
import { AppError } from '../errors';

export interface Sesion {
  accessToken: string;
  refreshToken: string;
  usuario: ReturnType<Usuario['toPublico']>;
}

export class AuthService {
  constructor(
    private readonly usuarios: IUsuarioRepository,
    private readonly hasher: IPasswordHasher,
    private readonly tokens: ITokenService,
  ) {}

  async registrar(datos: { nombre: string; email: string; password: string }): Promise<Usuario> {
    const email = datos.email.toLowerCase();
    if (await this.usuarios.buscarPorEmail(email)) {
      throw new AppError(409, 'El correo ya está registrado');
    }
    const passwordHash = await this.hasher.hash(datos.password);
    // El registro público siempre crea un Productor/Proveedor.
    return this.usuarios.crear({ nombre: datos.nombre, email, passwordHash, rol: 'productor' });
  }

  async iniciarSesion(email: string, password: string): Promise<Sesion> {
    const usuario = await this.usuarios.buscarPorEmail(email.toLowerCase());
    const valido =
      usuario !== null &&
      usuario.activo &&
      (await this.hasher.comparar(password, usuario.passwordHash));
    if (!usuario || !valido) throw new AppError(401, 'Credenciales inválidas');
    return this.emitirSesion(usuario);
  }

  async refrescar(refreshToken: string): Promise<Sesion> {
    let payload;
    try {
      payload = this.tokens.verificarRefresh(refreshToken);
    } catch {
      throw new AppError(401, 'Refresh token inválido o expirado');
    }
    const usuario = await this.usuarios.buscarPorId(payload.sub);
    if (!usuario || !usuario.activo) throw new AppError(401, 'Usuario no disponible');
    return this.emitirSesion(usuario);
  }

  async perfil(id: number): Promise<Usuario> {
    const usuario = await this.usuarios.buscarPorId(id);
    if (!usuario || !usuario.activo) throw new AppError(401, 'Usuario no disponible');
    return usuario;
  }

  async listarUsuarios(): Promise<Usuario[]> {
    return this.usuarios.listar();
  }

  private emitirSesion(usuario: Usuario): Sesion {
    const payload = { sub: usuario.id, rol: usuario.rol };
    return {
      accessToken: this.tokens.firmarAcceso(payload),
      refreshToken: this.tokens.firmarRefresh(payload),
      usuario: usuario.toPublico(),
    };
  }
}
