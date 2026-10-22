// src/utils/http_client_builder.ts
export class HttpClientError extends Error {
  constructor(message: string, public readonly status?: number) {
    super(message);
    this.name = 'HttpClientError';
  }
}

export interface HttpClientConfig {
  baseUrl: string;
  timeoutMs: number;
  headers: Record<string, string>;
  retries: number;
  retryDelayMs: number;
}

export interface RequestOptions {
  retry?: boolean;
}

const RETRYABLE_STATUS = new Set([429, 502, 503, 504]);
const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'PUT', 'DELETE', 'OPTIONS']);

export class HttpClient {
  constructor(private readonly config: HttpClientConfig) {}

  public get<T = unknown>(path: string, options?: RequestOptions): Promise<T> {
    return this.request<T>('GET', path, undefined, options);
  }

  public post<T = unknown>(path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    return this.request<T>('POST', path, body, options);
  }

  public async request<T = unknown>(method: string, path: string, body?: unknown, options: RequestOptions = {}): Promise<T> {
    if (!path.startsWith('/')) {
      throw new HttpClientError('La ruta debe empezar con "/"');
    }

    const retryAllowed = options.retry ?? IDEMPOTENT_METHODS.has(method.toUpperCase());
    const maxAttempts = (retryAllowed ? this.config.retries : 0) + 1;

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.send<T>(method, path, body);
      } catch (error) {
        if (attempt >= maxAttempts || !this.isRetryable(error)) throw error;
        await this.wait(attempt);
      }
    }
  }

  private isRetryable(error: unknown): boolean {
    if (!(error instanceof HttpClientError)) return false;
    return error.status === undefined || RETRYABLE_STATUS.has(error.status);
  }

  private wait(attempt: number): Promise<void> {
    const delay = this.config.retryDelayMs * 2 ** (attempt - 1) + Math.floor(Math.random() * 50);
    return new Promise((resolve) => setTimeout(resolve, delay));
  }

  private async send<T>(method: string, path: string, body?: unknown): Promise<T> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs);
    const headers = { ...this.config.headers, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) };

    try {
      const response = await fetch(new URL(path, this.config.baseUrl), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal
      });
      if (!response.ok) {
        throw new HttpClientError(`HTTP ${response.status}`, response.status);
      }

      const text = await response.text();
      if (!text) return undefined as T;
      return (response.headers.get('content-type')?.includes('json') ? JSON.parse(text) : text) as T;
    } catch (error: any) {
      if (error instanceof HttpClientError) throw error;
      if (error?.name === 'AbortError') throw new HttpClientError(`Tiempo de espera agotado (${this.config.timeoutMs} ms)`);
      throw new HttpClientError(`Error de red: ${error?.cause?.code ?? error?.message}`);
    } finally {
      clearTimeout(timer);
    }
  }
}

export class HttpClientBuilder {
  private baseUrl = '';
  private timeoutMs = 5000;
  private headers: Record<string, string> = {};
  private retries = 0;
  private retryDelayMs = 200;

  public setBaseUrl(url: string): this {
    this.baseUrl = url;
    return this;
  }

  public setTimeout(ms: number): this {
    this.timeoutMs = ms;
    return this;
  }

  public addHeader(key: string, value: string): this {
    this.headers[key] = value;
    return this;
  }

  public setBearerToken(token: string): this {
    this.headers['Authorization'] = `Bearer ${token}`;
    return this;
  }

  public setRetries(count: number, delayMs = 200): this {
    this.retries = count;
    this.retryDelayMs = delayMs;
    return this;
  }

  public build(): HttpClient {
    if (!this.baseUrl) {
      throw new Error('No se puede construir el cliente HTTP sin una URL base válida');
    }

    let parsed: URL;
    try {
      parsed = new URL(this.baseUrl);
    } catch {
      throw new Error(`URL base inválida: ${this.baseUrl}`);
    }
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('La URL base debe usar http o https');
    }
    if (!(this.timeoutMs > 0)) {
      throw new Error('El tiempo de espera debe ser mayor que 0');
    }
    if (!Number.isInteger(this.retries) || this.retries < 0 || this.retries > 5) {
      throw new Error('Los reintentos deben ser un entero entre 0 y 5');
    }

    return new HttpClient({
      baseUrl: this.baseUrl,
      timeoutMs: this.timeoutMs,
      headers: { ...this.headers },
      retries: this.retries,
      retryDelayMs: this.retryDelayMs
    });
  }
}
