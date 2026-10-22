// src/utils/serializable_transaction.ts
import { DataSource, EntityManager } from 'typeorm';

export interface RetryOptions {
  maxRetries: number;
  initialDelayMs: number;
  maxJitterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  logger?: { warn(message: string): void };
}

export const DEFAULT_RETRY_OPTIONS: RetryOptions = { maxRetries: 3, initialDelayMs: 100 };

const RETRYABLE_CODES = ['40001', '40P01'];
const RETRYABLE_MESSAGE = /could not serialize access|deadlock detected/i;

export const isRetryableTransactionError = (error: any): boolean => {
  const code = error?.code ?? error?.driverError?.code;
  return RETRYABLE_CODES.includes(code) || RETRYABLE_MESSAGE.test(String(error?.message ?? ''));
};

const silentLogger = { warn: () => undefined };

export async function executeSerializableTransaction<T>(
  operation: (attempt: number) => Promise<T>,
  options: RetryOptions = DEFAULT_RETRY_OPTIONS
): Promise<T> {
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const random = options.random ?? Math.random;
  const logger = options.logger ?? (process.env.NODE_ENV === 'test' ? silentLogger : console);
  const maxJitter = options.maxJitterMs ?? 50;
  let attempt = 0;

  while (true) {
    attempt++;
    try {
      return await operation(attempt);
    } catch (error: any) {
      if (!isRetryableTransactionError(error) || attempt > options.maxRetries) throw error;

      const delay = options.initialDelayMs * Math.pow(2, attempt - 1) + Math.floor(random() * maxJitter);
      logger.warn(`[RETRY_WARN] Transacción abortada por conflicto de concurrencia (Reintento ${attempt}/${options.maxRetries}). Reintentando en ${delay}ms...`);
      await sleep(delay);
    }
  }
}

export const runSerializable = <T>(
  dataSource: DataSource,
  work: (manager: EntityManager) => Promise<T>,
  options: RetryOptions = DEFAULT_RETRY_OPTIONS
): Promise<T> => executeSerializableTransaction(() => dataSource.transaction('SERIALIZABLE', work), options);
