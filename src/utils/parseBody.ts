import type { IncomingMessage } from 'node:http';

export function parseBody<T = unknown>(req: IncomingMessage): Promise<T> {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk: Buffer) => {
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({} as T);
      try {
        resolve(JSON.parse(data) as T);
      } catch {
        reject(new Error('JSON inválido en el body'));
      }
    });
    req.on('error', reject);
  });
}