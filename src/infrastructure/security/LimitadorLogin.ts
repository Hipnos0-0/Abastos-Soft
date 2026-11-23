import { env } from '../../config/env';
import { RedisClient } from '../cache/RedisClient';

export interface Bloqueo {
  bloqueado: boolean;
  reintentarEnSegundos: number;
}

const LIBRE: Bloqueo = { bloqueado: false, reintentarEnSegundos: 0 };

/**
 * Limita los intentos de login fallidos por IP y correo usando Redis (contador con TTL).
 * Si Redis no está disponible el limitador deja pasar (fail-open) para no tumbar el login.
 */
export class LimitadorLogin {
  private clave(ip: string | null, email: string): string {
    return `rl:login:${ip ?? 'desconocida'}:${email.trim().toLowerCase()}`;
  }

  async revisar(ip: string | null, email: string): Promise<Bloqueo> {
    try {
      const redis = await RedisClient.disponible();
      if (!redis) return LIBRE;
      const clave = this.clave(ip, email);
      const intentos = Number(await redis.get(clave));
      if (intentos < env.loginLimite.maxIntentos) return LIBRE;
      const ttl = await redis.ttl(clave);
      return {
        bloqueado: true,
        reintentarEnSegundos: ttl > 0 ? ttl : env.loginLimite.ventanaSegundos,
      };
    } catch {
      return LIBRE;
    }
  }

  async registrarFallo(ip: string | null, email: string): Promise<void> {
    try {
      const redis = await RedisClient.disponible();
      if (!redis) return;
      const clave = this.clave(ip, email);
      const intentos = await redis.incr(clave);
      if (intentos === 1) await redis.expire(clave, env.loginLimite.ventanaSegundos);
    } catch {
      // sin Redis no se limita
    }
  }

  async limpiar(ip: string | null, email: string): Promise<void> {
    try {
      const redis = await RedisClient.disponible();
      if (redis) await redis.del(this.clave(ip, email));
    } catch {
      // sin Redis no hay nada que limpiar
    }
  }
}

export const limitadorLogin = new LimitadorLogin();
