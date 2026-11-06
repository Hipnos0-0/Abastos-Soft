import bcrypt from 'bcryptjs';
import type { IPasswordHasher } from '../../application/ports/IPasswordHasher';

export class BcryptHasher implements IPasswordHasher {
  constructor(private readonly costo = 10) {}

  hash(passwordPlano: string): Promise<string> {
    return bcrypt.hash(passwordPlano, this.costo);
  }

  comparar(passwordPlano: string, hash: string): Promise<boolean> {
    return bcrypt.compare(passwordPlano, hash);
  }
}
