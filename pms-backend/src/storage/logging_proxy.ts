// src/storage/logging_proxy.ts
import { performance } from 'perf_hooks';

export interface ProxyLogger {
  log(message: string): void;
  error(message: string): void;
}

const summarize = (value: unknown): string => {
  if (typeof value === 'string') return value.length > 80 ? `${value.slice(0, 77)}...` : value;
  if (Buffer.isBuffer(value)) return `Buffer(${value.length})`;
  return typeof value;
};

export function createLoggingProxy<T extends object>(target: T, serviceName: string, logger: ProxyLogger = console): T {
  return new Proxy(target, {
    get(obj, prop, receiver) {
      const value = Reflect.get(obj, prop, receiver);
      if (typeof prop !== 'string' || prop === 'constructor' || typeof value !== 'function') return value;

      return (...args: unknown[]) => {
        const label = `${serviceName}.${prop}(${args.map(summarize).join(', ')})`;
        const start = performance.now();
        const elapsed = () => (performance.now() - start).toFixed(2);
        const succeed = <R>(result: R): R => {
          logger.log(`[AUDITORÍA] ${label} completó en ${elapsed()} ms`);
          return result;
        };
        const fail = (error: any): never => {
          logger.error(`[AUDITORÍA] ${label} falló en ${elapsed()} ms: ${error?.message ?? error}`);
          throw error;
        };

        let result: any;
        try {
          result = value.apply(obj, args);
        } catch (error) {
          return fail(error);
        }
        return result && typeof result.then === 'function' ? result.then(succeed, fail) : succeed(result);
      };
    }
  });
}
