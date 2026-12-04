import jwt, { type SignOptions } from 'jsonwebtoken';
import type { ITokenService, PayloadToken } from '../../application/ports/ITokenService';
import { esRol } from '../../domain/Rol';
import { env } from '../../config/env';

type TipoToken = 'acceso' | 'refresh';

export class JwtTokenService implements ITokenService {
  firmarAcceso(payload: PayloadToken): string {
    return this.firmar(payload, env.jwt.secret, env.jwt.expiresIn, 'acceso');
  }

  firmarRefresh(payload: PayloadToken): string {
    return this.firmar(payload, env.jwt.refreshSecret, env.jwt.refreshExpiresIn, 'refresh');
  }

  verificarAcceso(token: string): PayloadToken {
    return this.leer(token, env.jwt.secret, 'acceso');
  }

  verificarRefresh(token: string): PayloadToken {
    return this.leer(token, env.jwt.refreshSecret, 'refresh');
  }

  private firmar(
    payload: PayloadToken,
    secreto: string,
    expiresIn: string,
    tipo: TipoToken,
  ): string {
    return jwt.sign({ rol: payload.rol, tipo }, secreto, {
      subject: String(payload.sub),
      expiresIn: expiresIn as SignOptions['expiresIn'],
      algorithm: 'HS256',
    });
  }

  /** Un token de renovación no sirve como token de acceso, aunque compartan secreto. */
  private leer(token: string, secreto: string, tipo: TipoToken): PayloadToken {
    const decodificado = jwt.verify(token, secreto, { algorithms: ['HS256'] });
    if (typeof decodificado === 'string') throw new Error('Token inválido');
    if (decodificado['tipo'] !== tipo) throw new Error('Tipo de token incorrecto');
    const rol: unknown = decodificado['rol'];
    const sub = Number(decodificado.sub);
    if (!esRol(rol) || !Number.isInteger(sub)) throw new Error('Token inválido');
    return { sub, rol };
  }
}
