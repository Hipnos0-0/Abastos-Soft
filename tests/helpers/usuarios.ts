import { randomUUID } from 'node:crypto';
import type { Rol } from '../../src/domain/Rol';
import { migrar } from '../../src/infrastructure/database/migrar';
import { UsuarioRepositoryPostgres } from '../../src/infrastructure/repositories/UsuarioRepositoryPostgres';
import { BcryptHasher } from '../../src/infrastructure/security/BcryptHasher';
import { api } from './app';

const CONTRASENA = 'ClavePruebas123';

/** Crea un usuario con el rol indicado y devuelve su token de acceso. */
export async function tokenDeRol(rol: Rol): Promise<string> {
  await migrar();
  const email = `${rol}-${randomUUID()}@pruebas.test`;
  const hash = await new BcryptHasher(4).hash(CONTRASENA);
  await new UsuarioRepositoryPostgres().crear({
    nombre: `Usuario ${rol}`,
    email,
    passwordHash: hash,
    rol,
  });
  const respuesta = await api().post('/api/v1/auth/login').send({ email, password: CONTRASENA });
  return (respuesta.body as { accessToken: string }).accessToken;
}

export const conToken = (token: string): { Authorization: string } => ({
  Authorization: `Bearer ${token}`,
});
