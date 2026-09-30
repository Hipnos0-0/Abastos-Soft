export enum EstadoVenta {
  PENDIENTE = 'PENDIENTE',
  LIQUIDADA = 'LIQUIDADA',
  CANCELADA = 'CANCELADA',
}

export interface Venta {
  id: number;
  cliente: string;
  producto: string;
  cantidad: number;
  total: number;
  estado?: EstadoVenta;
}

// Lo que llega del body al crear una venta — aún sin id (lo asigna el sistema)
export type NuevaVentaInput = Omit<Venta, 'id' | 'estado'> & {
  precioUnitario?: number;
};

// Para actualizar, cualquier campo es opcional
export type ActualizarVentaInput = Partial<Omit<Venta, 'id'>>;