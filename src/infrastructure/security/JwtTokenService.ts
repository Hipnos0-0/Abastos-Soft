import jwt, { type SignOptions } from 'jsonwebtoken';
import type { ITokenService, PayloadToken } from '../../application/ports/ITokenService';
import { esRol } from '../../domain/Rol';
import { env } from '../../config/env';

export class JwtTokenService implements ITokenService {
  firmarAcceso(payload: PayloadToken): string {
    return this.firmar(payload, env.jwt.secret, env.jwt.expiresIn);
  }

  firmarRefresh(payload: PayloadToken): string {
    return this.firmar(payload, env.jwt.refreshSecret, env.jwt.refreshExpiresIn);
  }

  verificarAcceso(token: string): PayloadToken {
    return this.leer(token, env.jwt.secret);
  }

  verificarRefresh(token: string): PayloadToken {
    return this.leer(token, env.jwt.refreshSecret);
  }

  private firmar(payload: PayloadToken, secreto: string, expiresIn: string): string {
    return jwt.sign({ rol: payload.rol }, secreto, {
      subject: String(payload.sub),
      expiresIn: expiresIn as SignOptions['expiresIn'],
      algorithm: 'HS256',
    });
  }

  private leer(token: string, secreto: string): PayloadToken {
    const decodificado = jwt.verify(token, secreto, { algorithms: ['HS256'] });
    if (typeof decodificado === 'string') throw new Error('Token inválido');
    const rol: unknown = decodificado['rol'];
    const sub = Number(decodificado.sub);
    if (!esRol(rol) || !Number.isInteger(sub)) throw new Error('Token inválido');
    return { sub, rol };
  }
}
