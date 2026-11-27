import type {
  Analitica,
  DatosExportacion,
  OpcionesAnalitica,
  VentaDetalle,
} from '../../domain/entities/Reportes';

/** Trabajo intensivo en CPU que no debe correr en el hilo principal (event loop). */
export type TareaPesada =
  | { tipo: 'analitica'; ventas: VentaDetalle[]; opciones: OpcionesAnalitica }
  | { tipo: 'excel'; datos: DatosExportacion }
  | { tipo: 'pdf'; datos: DatosExportacion };

export interface ResultadoPesado<T> {
  resultado: T;
  /** Identificador del hilo trabajador que hizo el cálculo (nunca es el hilo principal, 0). */
  hilo: number;
  /** Milisegundos que tardó el trabajo dentro del hilo trabajador. */
  ms: number;
}

export interface IProcesadorPesado {
  analizar(
    ventas: VentaDetalle[],
    opciones: OpcionesAnalitica,
  ): Promise<ResultadoPesado<Analitica>>;
  generarExcel(datos: DatosExportacion): Promise<ResultadoPesado<Buffer>>;
  generarPdf(datos: DatosExportacion): Promise<ResultadoPesado<Buffer>>;
}
