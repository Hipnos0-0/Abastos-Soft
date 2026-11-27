import type { IReportesRepositorio } from '../../application/ports/IReportes';
import { AppError } from '../../application/errors';
import type {
  Balance,
  BalanceBodega,
  FiltroReporte,
  VentaDetalle,
} from '../../domain/entities/Reportes';
import { PostgresClient } from '../database/PostgresClient';

/** La bodega opera en la Ciudad de México: los días y los rangos se interpretan en esa zona. */
const ZONA = 'America/Mexico_City';

const num = (valor: unknown): number =>
  Math.round((Number(valor ?? 0) + Number.EPSILON) * 100) / 100;
const entero = (valor: unknown): number => Number(valor ?? 0);
/** Kilogramos (numeric de Postgres) a toneladas con 3 decimales. */
const toneladas = (kg: unknown): number =>
  Math.round((Number(kg ?? 0) / 1000 + Number.EPSILON) * 1000) / 1000;

/** Construye el WHERE parametrizado; nunca se concatenan valores del usuario en el SQL. */
class Condiciones {
  readonly valores: unknown[] = [];
  readonly clausulas: string[] = [];

  agregar(clausula: (marcador: string) => string, valor: unknown): void {
    this.valores.push(valor);
    this.clausulas.push(clausula(`$${this.valores.length}`));
  }

  get where(): string {
    return this.clausulas.length ? `AND ${this.clausulas.join(' AND ')}` : '';
  }
}

/** Filtros sobre el momento de la venta (timestamptz), de forma que se aproveche el índice por fecha. */
function filtrarVentas(filtro: FiltroReporte): Condiciones {
  const c = new Condiciones();
  if (filtro.desde) {
    c.agregar((m) => `vt.fecha >= (${m}::date)::timestamp AT TIME ZONE '${ZONA}'`, filtro.desde);
  }
  if (filtro.hasta) {
    c.agregar(
      (m) => `vt.fecha < ((${m}::date + 1)::timestamp AT TIME ZONE '${ZONA}')`,
      filtro.hasta,
    );
  }
  if (filtro.productorId) c.agregar((m) => `lt.productor_id = ${m}`, filtro.productorId);
  if (filtro.productoId) c.agregar((m) => `lt.producto_id = ${m}`, filtro.productoId);
  return c;
}

/** Filtros sobre una columna de tipo date (entradas y liquidaciones). */
function filtrarFechas(
  filtro: FiltroReporte,
  columna: string,
  columnaProductor: string,
): Condiciones {
  const c = new Condiciones();
  if (filtro.desde) c.agregar((m) => `${columna} >= ${m}::date`, filtro.desde);
  if (filtro.hasta) c.agregar((m) => `${columna} <= ${m}::date`, filtro.hasta);
  if (filtro.productorId) c.agregar((m) => `${columnaProductor} = ${m}`, filtro.productorId);
  return c;
}

export class ReportesPostgres implements IReportesRepositorio {
  private get db() {
    return PostgresClient.obtener();
  }

  async ventasDetalle(filtro: FiltroReporte, maximo: number): Promise<VentaDetalle[]> {
    const c = filtrarVentas(filtro);
    const { rows } = await this.db.query(
      `SELECT vt.id,
              to_char(vt.fecha AT TIME ZONE '${ZONA}', 'YYYY-MM-DD') AS dia,
              vt.cantidad_cajas AS cajas, vt.precio_unitario, vt.total, vt.tipo_pago,
              lt.producto_id, pr.nombre AS producto,
              lt.productor_id, pd.nombre AS productor, lt.frescura
         FROM ventas vt
         JOIN lotes lt ON lt.id = vt.tarima_lote_id
         JOIN productos_agricolas pr ON pr.id = lt.producto_id
         JOIN productores pd ON pd.id = lt.productor_id
        WHERE vt.eliminado_en IS NULL ${c.where}
        ORDER BY vt.fecha, vt.id
        LIMIT ${maximo + 1}`,
      c.valores,
    );
    if (rows.length > maximo) {
      throw new AppError(
        422,
        `El reporte supera ${maximo} ventas. Acota el periodo con 'desde' y 'hasta'.`,
      );
    }
    return rows.map((r) => ({
      id: entero(r.id),
      dia: String(r.dia),
      cajas: entero(r.cajas),
      precioUnitario: num(r.precio_unitario),
      total: num(r.total),
      tipoPago: String(r.tipo_pago),
      productoId: entero(r.producto_id),
      producto: String(r.producto),
      productorId: entero(r.productor_id),
      productor: String(r.productor),
      frescura: entero(r.frescura),
    }));
  }

  async balance(filtro: FiltroReporte): Promise<Balance> {
    const ventas = filtrarVentas(filtro);
    const entradas = filtrarFechas(filtro, 'e.fecha', 'lt.productor_id');
    if (filtro.productoId) entradas.agregar((m) => `lt.producto_id = ${m}`, filtro.productoId);
    const liquidaciones = filtrarFechas(filtro, 'l.fecha', 'l.productor_id');

    const [porPago, estados, inventario, liq] = await Promise.all([
      this.db.query(
        `SELECT vt.tipo_pago, count(*) AS transacciones, COALESCE(sum(vt.total), 0) AS total
           FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
          WHERE vt.eliminado_en IS NULL ${ventas.where}
          GROUP BY vt.tipo_pago ORDER BY total DESC`,
        ventas.valores,
      ),
      this.db.query(
        `SELECT e.estado, count(DISTINCT e.id) AS entradas
           FROM entradas_consignacion e JOIN lotes lt ON lt.entrada_id = e.id
          WHERE e.eliminado_en IS NULL AND lt.eliminado_en IS NULL ${entradas.where}
          GROUP BY e.estado ORDER BY e.estado`,
        entradas.valores,
      ),
      this.db.query(
        `SELECT COALESCE(sum(lt.cantidad_cajas), 0) AS recibidas,
                COALESCE(sum(v.cajas), 0) AS vendidas,
                COALESCE(sum(lt.peso_kg), 0) AS kg_recibidos,
                COALESCE(sum(v.kg), 0) AS kg_vendidos
           FROM lotes lt
           JOIN entradas_consignacion e ON e.id = lt.entrada_id AND e.eliminado_en IS NULL
           LEFT JOIN LATERAL (
             SELECT sum(vt.cantidad_cajas) AS cajas,
                    sum(vt.cantidad_cajas * COALESCE(lt.peso_kg, 0) / lt.cantidad_cajas) AS kg
               FROM ventas vt
              WHERE vt.tarima_lote_id = lt.id AND vt.eliminado_en IS NULL) v ON TRUE
          WHERE lt.eliminado_en IS NULL ${entradas.where}`,
        entradas.valores,
      ),
      this.db.query(
        `SELECT count(*) AS cantidad,
                COALESCE(sum(l.total_bruto), 0) AS total_bruto, COALESCE(sum(l.comision), 0) AS comision,
                COALESCE(sum(l.mermas), 0) AS mermas, COALESCE(sum(l.anticipos), 0) AS anticipos,
                COALESCE(sum(l.descuentos), 0) AS descuentos, COALESCE(sum(l.total_neto), 0) AS total_neto
           FROM liquidaciones_productor l
          WHERE l.eliminado_en IS NULL ${liquidaciones.where}`,
        liquidaciones.valores,
      ),
    ]);

    const transacciones = porPago.rows.reduce((a, r) => a + entero(r.transacciones), 0);
    const totalVentas = porPago.rows.reduce((a, r) => a + Number(r.total), 0);
    const cajasVentas = await this.cajasVendidas(filtro);
    const recibidas = entero(inventario.rows[0]?.recibidas);
    const vendidas = entero(inventario.rows[0]?.vendidas);
    const l = liq.rows[0] ?? {};

    return {
      periodo: { desde: filtro.desde ?? null, hasta: filtro.hasta ?? null },
      ventas: {
        transacciones,
        cajas: cajasVentas,
        total: num(totalVentas),
        ticketPromedio: transacciones ? num(totalVentas / transacciones) : 0,
        porTipoPago: porPago.rows.map((r) => ({
          tipoPago: String(r.tipo_pago),
          transacciones: entero(r.transacciones),
          total: num(r.total),
        })),
      },
      inventario: {
        entradasPorEstado: estados.rows.map((r) => ({
          estado: String(r.estado),
          entradas: entero(r.entradas),
        })),
        cajasRecibidas: recibidas,
        cajasVendidas: vendidas,
        cajasDisponibles: recibidas - vendidas,
        toneladasRecibidas: toneladas(inventario.rows[0]?.kg_recibidos),
        toneladasVendidas: toneladas(inventario.rows[0]?.kg_vendidos),
        rotacionPorcentaje: recibidas ? num((vendidas / recibidas) * 100) : 0,
      },
      liquidaciones: {
        cantidad: entero(l.cantidad),
        totalBruto: num(l.total_bruto),
        comision: num(l.comision),
        mermas: num(l.mermas),
        anticipos: num(l.anticipos),
        descuentos: num(l.descuentos),
        totalNeto: num(l.total_neto),
      },
    };
  }

  private async cajasVendidas(filtro: FiltroReporte): Promise<number> {
    const c = filtrarVentas(filtro);
    const { rows } = await this.db.query(
      `SELECT COALESCE(sum(vt.cantidad_cajas), 0) AS cajas
         FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
        WHERE vt.eliminado_en IS NULL ${c.where}`,
      c.valores,
    );
    return entero(rows[0]?.cajas);
  }

  async balanceBodega(filtro: FiltroReporte, comisionPorcentaje: number): Promise<BalanceBodega> {
    const ventas = filtrarVentas(filtro);
    const entradas = filtrarFechas(filtro, 'e.fecha', 'lt.productor_id');
    if (filtro.productoId) entradas.agregar((m) => `lt.producto_id = ${m}`, filtro.productoId);
    const liquidaciones = filtrarFechas(filtro, 'l.fecha', 'l.productor_id');
    const mermas = filtrarFechas(filtro, 'l.fecha', 'l.productor_id');
    if (filtro.productoId) mermas.agregar((m) => `vl.producto_id = ${m}`, filtro.productoId);

    // Kilos vendidos = cajas vendidas x peso medio por caja del lote (los lotes sin peso suman 0)
    const KG_VENDIDOS = 'vt.cantidad_cajas * COALESCE(lt.peso_kg, 0) / lt.cantidad_cajas';

    const [
      ventasProductor,
      recibidoProductor,
      liquidadoProductor,
      ventasProducto,
      recibidoProducto,
      mermaProducto,
      pendiente,
      sinPeso,
    ] = await Promise.all([
      this.db.query(
        `SELECT lt.productor_id, pd.nombre, sum(vt.cantidad_cajas) AS cajas, sum(vt.total) AS venta,
                sum(${KG_VENDIDOS}) AS kg
           FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
           JOIN productores pd ON pd.id = lt.productor_id
          WHERE vt.eliminado_en IS NULL ${ventas.where}
          GROUP BY lt.productor_id, pd.nombre`,
        ventas.valores,
      ),
      this.db.query(
        `SELECT lt.productor_id, pd.nombre, sum(lt.cantidad_cajas) AS cajas,
                COALESCE(sum(lt.peso_kg), 0) AS kg
           FROM lotes lt JOIN entradas_consignacion e ON e.id = lt.entrada_id AND e.eliminado_en IS NULL
           JOIN productores pd ON pd.id = lt.productor_id
          WHERE lt.eliminado_en IS NULL ${entradas.where}
          GROUP BY lt.productor_id, pd.nombre`,
        entradas.valores,
      ),
      this.db.query(
        `SELECT l.productor_id, pd.nombre, sum(l.comision) AS comision, sum(l.total_neto) AS neto,
                sum(l.mermas) AS mermas, sum(l.total_bruto) AS bruto
           FROM liquidaciones_productor l JOIN productores pd ON pd.id = l.productor_id
          WHERE l.eliminado_en IS NULL ${liquidaciones.where}
          GROUP BY l.productor_id, pd.nombre`,
        liquidaciones.valores,
      ),
      this.db.query(
        `SELECT lt.producto_id, pr.nombre, sum(vt.cantidad_cajas) AS cajas, sum(vt.total) AS venta,
                sum(${KG_VENDIDOS}) AS kg
           FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
           JOIN productos_agricolas pr ON pr.id = lt.producto_id
          WHERE vt.eliminado_en IS NULL ${ventas.where}
          GROUP BY lt.producto_id, pr.nombre`,
        ventas.valores,
      ),
      this.db.query(
        `SELECT lt.producto_id, pr.nombre, sum(lt.cantidad_cajas) AS cajas,
                COALESCE(sum(lt.peso_kg), 0) AS kg
           FROM lotes lt JOIN entradas_consignacion e ON e.id = lt.entrada_id AND e.eliminado_en IS NULL
           JOIN productos_agricolas pr ON pr.id = lt.producto_id
          WHERE lt.eliminado_en IS NULL ${entradas.where}
          GROUP BY lt.producto_id, pr.nombre`,
        entradas.valores,
      ),
      // Las mermas se liquidan por entrada: se reparten entre sus productos según lo que vendió cada uno
      this.db.query(
        `WITH venta_lote AS (
           SELECT lt.entrada_id, lt.producto_id, sum(vt.total) AS venta
             FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
            WHERE vt.eliminado_en IS NULL
            GROUP BY lt.entrada_id, lt.producto_id),
         venta_entrada AS (
           SELECT entrada_id, sum(venta) AS venta FROM venta_lote GROUP BY entrada_id)
         SELECT vl.producto_id,
                sum(l.mermas * vl.venta / ve.venta) AS merma,
                sum(l.total_bruto * vl.venta / ve.venta) AS bruto
           FROM venta_lote vl
           JOIN venta_entrada ve ON ve.entrada_id = vl.entrada_id AND ve.venta > 0
           JOIN liquidaciones_productor l ON l.entrada_id = vl.entrada_id AND l.eliminado_en IS NULL
          WHERE TRUE ${mermas.where}
          GROUP BY vl.producto_id`,
        mermas.valores,
      ),
      this.db.query(
        `SELECT COALESCE(sum(vt.total), 0) AS venta
           FROM ventas vt JOIN lotes lt ON lt.id = vt.tarima_lote_id
          WHERE vt.eliminado_en IS NULL ${ventas.where}
            AND NOT EXISTS (SELECT 1 FROM liquidaciones_productor l
                             WHERE l.entrada_id = lt.entrada_id AND l.eliminado_en IS NULL)`,
        ventas.valores,
      ),
      this.db.query(
        `SELECT count(*) AS lotes
           FROM lotes lt JOIN entradas_consignacion e ON e.id = lt.entrada_id AND e.eliminado_en IS NULL
          WHERE lt.eliminado_en IS NULL AND lt.peso_kg IS NULL ${entradas.where}`,
        entradas.valores,
      ),
    ]);

    const factor = comisionPorcentaje / 100;
    const porcentaje = (parte: number, total: number): number =>
      total ? num((parte / total) * 100) : 0;

    // ---- Por productor: se unen los conjuntos (un productor puede estar en unos y no en otros) ----
    const productores = new Map<
      number,
      {
        productor: string;
        recibidas: number;
        vendidas: number;
        kgRecibidos: number;
        kgVendidos: number;
        venta: number;
        comisionLiq: number;
        neto: number;
        merma: number;
        bruto: number;
      }
    >();
    const filaProductor = (id: number, nombre: string) => {
      let f = productores.get(id);
      if (!f) {
        f = {
          productor: nombre,
          recibidas: 0,
          vendidas: 0,
          kgRecibidos: 0,
          kgVendidos: 0,
          venta: 0,
          comisionLiq: 0,
          neto: 0,
          merma: 0,
          bruto: 0,
        };
        productores.set(id, f);
      }
      return f;
    };
    for (const r of ventasProductor.rows) {
      const f = filaProductor(entero(r.productor_id), String(r.nombre));
      f.vendidas = entero(r.cajas);
      f.venta = Number(r.venta);
      f.kgVendidos = Number(r.kg);
    }
    for (const r of recibidoProductor.rows) {
      const f = filaProductor(entero(r.productor_id), String(r.nombre));
      f.recibidas = entero(r.cajas);
      f.kgRecibidos = Number(r.kg);
    }
    for (const r of liquidadoProductor.rows) {
      const f = filaProductor(entero(r.productor_id), String(r.nombre));
      f.comisionLiq = Number(r.comision);
      f.neto = Number(r.neto);
      f.merma = Number(r.mermas);
      f.bruto = Number(r.bruto);
    }
    const porProductor = [...productores.entries()]
      .map(([productorId, f]) => ({
        productorId,
        productor: f.productor,
        cajasRecibidas: f.recibidas,
        cajasVendidas: f.vendidas,
        toneladasRecibidas: toneladas(f.kgRecibidos),
        toneladasVendidas: toneladas(f.kgVendidos),
        ventaBruta: num(f.venta),
        comisionEstimada: num(f.venta * factor),
        comisionLiquidada: num(f.comisionLiq),
        mermaMonto: num(f.merma),
        margenMermaPorcentaje: porcentaje(f.merma, f.bruto),
        netoLiquidado: num(f.neto),
      }))
      .sort((a, b) => b.ventaBruta - a.ventaBruta || a.productor.localeCompare(b.productor));

    // ---- Por producto (perecedero): recibido, vendido y merma asignada ----
    const productos = new Map<
      number,
      {
        producto: string;
        recibidas: number;
        vendidas: number;
        kgRecibidos: number;
        kgVendidos: number;
        venta: number;
        merma: number;
        bruto: number;
      }
    >();
    const filaProducto = (id: number, nombre: string) => {
      let f = productos.get(id);
      if (!f) {
        f = {
          producto: nombre,
          recibidas: 0,
          vendidas: 0,
          kgRecibidos: 0,
          kgVendidos: 0,
          venta: 0,
          merma: 0,
          bruto: 0,
        };
        productos.set(id, f);
      }
      return f;
    };
    for (const r of ventasProducto.rows) {
      const f = filaProducto(entero(r.producto_id), String(r.nombre));
      f.vendidas = entero(r.cajas);
      f.venta = Number(r.venta);
      f.kgVendidos = Number(r.kg);
    }
    for (const r of recibidoProducto.rows) {
      const f = filaProducto(entero(r.producto_id), String(r.nombre));
      f.recibidas = entero(r.cajas);
      f.kgRecibidos = Number(r.kg);
    }
    for (const r of mermaProducto.rows) {
      const f = productos.get(entero(r.producto_id));
      if (f) {
        f.merma = Number(r.merma);
        f.bruto = Number(r.bruto);
      }
    }
    const porProducto = [...productos.entries()]
      .map(([productoId, f]) => ({
        productoId,
        producto: f.producto,
        cajasRecibidas: f.recibidas,
        toneladasRecibidas: toneladas(f.kgRecibidos),
        cajasVendidas: f.vendidas,
        toneladasVendidas: toneladas(f.kgVendidos),
        ventaBruta: num(f.venta),
        precioPromedio: f.vendidas ? num(f.venta / f.vendidas) : 0,
        comisionEstimada: num(f.venta * factor),
        mermaMonto: num(f.merma),
        margenMermaPorcentaje: porcentaje(f.merma, f.bruto),
      }))
      .sort((a, b) => b.ventaBruta - a.ventaBruta || a.producto.localeCompare(b.producto));

    // ---- Totales ----
    const suma = (valores: number[]): number => valores.reduce((a, b) => a + b, 0);
    const ventaBruta = suma(ventasProducto.rows.map((r) => Number(r.venta)));
    const kgRecibidos = suma(recibidoProducto.rows.map((r) => Number(r.kg)));
    const kgVendidos = suma(ventasProducto.rows.map((r) => Number(r.kg)));
    const mermaTotal = suma(liquidadoProductor.rows.map((r) => Number(r.mermas)));
    const brutoLiquidado = suma(liquidadoProductor.rows.map((r) => Number(r.bruto)));

    return {
      periodo: { desde: filtro.desde ?? null, hasta: filtro.hasta ?? null },
      comisionPorcentaje,
      volumen: {
        toneladasRecibidas: toneladas(kgRecibidos),
        toneladasVendidas: toneladas(kgVendidos),
        toneladasDisponibles: toneladas(kgRecibidos - kgVendidos),
        rotacionPorcentaje: porcentaje(kgVendidos, kgRecibidos),
        lotesSinPeso: entero(sinPeso.rows[0]?.lotes),
      },
      resumen: {
        ventaBruta: num(ventaBruta),
        ingresoEstimadoBodega: num(ventaBruta * factor),
        comisionNeta: num(suma(porProductor.map((f) => f.comisionLiquidada))),
        comisionPorLiquidar: num(Number(pendiente.rows[0]?.venta ?? 0) * factor),
        mermaTotal: num(mermaTotal),
        margenMermaPorcentaje: porcentaje(mermaTotal, brutoLiquidado),
        netoLiquidadoProductores: num(suma(porProductor.map((f) => f.netoLiquidado))),
      },
      porProductor,
      porProducto,
    };
  }
}
