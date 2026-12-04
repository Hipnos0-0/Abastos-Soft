import { createHash } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { RedisClient } from '../cache/RedisClient';

const PREFIJO = 'jwt:revocado:';

function clave(token: string): string {
  return PREFIJO + createHash('sha256').update(token).digest('hex');
}

/**
 * Lista negra de tokens JWT en Redis (revocación tras cerrar sesión).
 * Cada token revocado se guarda con una caducidad igual a lo que le queda de vida, así que la
 * lista se limpia sola. Si Redis no responde, no se bloquea el servicio (falla abierta): la
 * firma y la expiración del token se siguen validando siempre.
 */
export class ListaNegraTokens {
  /** Revoca el token hasta su fecha de expiración. Devuelve false si no se pudo guardar. */
  async revocar(token: string): Promise<boolean> {
    const decodificado = jwt.decode(token);
    const exp =
      decodificado && typeof decodificado === 'object' ? Number(decodificado['exp']) : NaN;
    const segundos = Number.isFinite(exp) ? Math.ceil(exp - Date.now() / 1000) : 3600;
    if (segundos <= 0) return true; // ya expiró: no hace falta guardarlo
    try {
      const redis = await RedisClient.disponible();
      if (!redis) return false;
      await redis.set(clave(token), '1', 'EX', segundos);
      return true;
    } catch {
      return false;
    }
  }

  async estaRevocado(token: string): Promise<boolean> {
    try {
      const redis = await RedisClient.disponible();
      if (!redis) return false;
      return (await redis.exists(clave(token))) === 1;
    } catch {
      return false;
    }
  }
}

export const listaNegraTokens = new ListaNegraTokens();
