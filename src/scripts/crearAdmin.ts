import { migrar } from '../infrastructure/database/migrar';
import { PostgresClient } from '../infrastructure/database/PostgresClient';
import { UsuarioRepositoryPostgres } from '../infrastructure/repositories/UsuarioRepositoryPostgres';
import { BcryptHasher } from '../infrastructure/security/BcryptHasher';

async function main(): Promise<void> {
  const [email, password] = process.argv.slice(2);
  if (!email || !password) {
    console.error('Uso: npm run crear-admin -- correo@dominio.com Contraseña123');
    process.exit(1);
  }
  await migrar();
  const repo = new UsuarioRepositoryPostgres();
  const hash = await new BcryptHasher(10).hash(password);
  const usuario = await repo.crear({
    nombre: 'Administrador',
    email: email.toLowerCase(),
    passwordHash: hash,
    rol: 'administrador_bodega',
  });
  console.log(`Administrador creado: ${usuario.email} (id ${usuario.id})`);
  await PostgresClient.cerrar();
}

main().catch((err: unknown) => {
  console.error('No se pudo crear el administrador:', err instanceof Error ? err.message : err);
  process.exit(1);
});
