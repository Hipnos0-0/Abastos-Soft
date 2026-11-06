import type { Rol } from '../../domain/Rol';

export interface PayloadToken {
  sub: number;
  rol: Rol;
}

export interface ITokenService {
  firmarAcceso(payload: PayloadToken): string;
  firmarRefresh(payload: PayloadToken): string;
  verificarAcceso(token: string): PayloadToken;
  verificarRefresh(token: string): PayloadToken;
}
