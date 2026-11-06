export class AppError extends Error {
  constructor(
    public readonly status: number,
    mensaje: string,
    public readonly detalles?: unknown,
  ) {
    super(mensaje);
    this.name = 'AppError';
  }
}
