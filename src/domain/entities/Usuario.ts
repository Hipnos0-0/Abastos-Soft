import type { Rol } from '../Rol';

export class Usuario {
  constructor(
    public readonly id: number,
    public readonly nombre: string,
    public readonly email: string,
    public readonly passwordHash: string,
    public readonly rol: Rol,
    public readonly activo: boolean,
    public readonly creadoEn: Date,
  ) {}

  /** Representación segura: nunca expone el hash de la contraseña. */
  toPublico(): {
    id: number;
    nombre: string;
    email: string;
    rol: Rol;
    activo: boolean;
    creadoEn: Date;
  } {
    return {
      id: this.id,
      nombre: this.nombre,
      email: this.email,
      rol: this.rol,
      activo: this.activo,
      creadoEn: this.creadoEn,
    };
  }
}
