import type { IncomingMessage } from 'node:http';

export function logger(req: IncomingMessage): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] ${req.method} ${req.url}`);
}