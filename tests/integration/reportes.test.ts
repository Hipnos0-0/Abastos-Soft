import ExcelJS from 'exceljs';
import type { Response } from 'superagent';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';
import { crearEntradaConLote, crearProducto, crearProductor } from '../helpers/fixtures';
import { procesadorReportes } from '../../src/composition';

/** Descarga binaria (xlsx / pdf) como Buffer. */
const binario = (res: Response, cb: (error: Error | null, cuerpo: Buffer) => void): void => {
  const partes: Buffer[] = [];
  res.on('data', (p: Buffer) => partes.push(p));
  res.on('end', () => cb(null, Buffer.concat(partes)));
};

const RUTAS = [
  '/api/v1/reportes/analitica',
  '/api/v1/reportes/balance',
  '/api/v1/reportes/balance-bodega',
  '/api/v1/reportes/exportar/excel',
  '/api/v1/reportes/exportar/pdf',
];

describe('Reportes analíticos y Worker Threads (e4.1)', () => {
  let admin: string;
  let cajero: string;
  let productorToken: string;
  let productorId: number;
  let productoA: number;
  let productoB: number;
  let entrada1: number;
  let lote2: number;
  /** Aísla los datos de esta prueba del resto de las suites (comparten la base). */
  let filtro: string;

  const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

  const vender = (token: string, tarimaLoteId: number, cantidadCajas: number, tipoPago: string) =>
    api()
      .post('/api/v1/ventas-mayoreo')
      .set(conToken(token))
      .send({ tarimaLoteId, cantidadCajas, tipoPago });

  const get = (ruta: string, token = admin) => api().get(ruta).set(conToken(token));

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    cajero = await tokenDeRol('cajero_bascula');
    productorToken = await tokenDeRol('productor');
    productorId = await crearProductor(admin);
    productoA = await crearProducto(admin);
    productoB = await crearProducto(admin);
    filtro = `productor=${productorId}`;

    // Entrada 1: 10 cajas de A (500 kg) a $100, todas vendidas (6 contado + 4 crédito) y liquidada
    const e1 = await crearEntradaConLote(admin, productorId, productoA, 10, 100, 500);
    entrada1 = e1.id;
    await vender(admin, e1.lotes[0].id, 6, 'contado');
    await vender(admin, e1.lotes[0].id, 4, 'credito');
    const liq = await api()
      .post('/api/v1/liquidaciones')
      .set(conToken(admin))
      .send({ entradaId: entrada1, mermas: 50, anticipos: 150 });
    expect(liq.status).toBe(201);

    // Entrada 2: 20 cajas de B (1 000 kg) a $50, solo se venden 5 (queda inventario)
    const e2 = await crearEntradaConLote(admin, productorId, productoB, 20, 50, 1000);
    lote2 = e2.lotes[0].id;
    expect((await vender(admin, lote2, 5, 'contado')).status).toBe(201);
  });

  afterAll(async () => {
    await procesadorReportes.cerrar();
    await detenerServidor();
  });

  describe('seguridad y contrato', () => {
    it.each(RUTAS)('GET %s sin token responde 401', async (ruta) => {
      expect((await api().get(ruta)).status).toBe(401);
    });

    it.each(RUTAS)('GET %s con rol productor responde 403', async (ruta) => {
      expect((await get(ruta, productorToken)).status).toBe(403);
    });

    it('la báscula ve analítica y balance, pero no el balance de bodega ni las exportaciones', async () => {
      expect((await get(`/api/v1/reportes/balance?${filtro}`, cajero)).status).toBe(200);
      expect((await get(`/api/v1/reportes/analitica?${filtro}`, cajero)).status).toBe(200);
      for (const ruta of RUTAS.slice(2)) expect((await get(ruta, cajero)).status).toBe(403);
    });

    it('rechaza métodos que no son GET con 405 y cabecera Allow', async () => {
      const r = await api().post('/api/v1/reportes/balance').set(conToken(admin)).send({});
      expect(r.status).toBe(405);
      expect(r.headers.allow).toBe('GET');
      expect((await api().delete('/api/v1/reportes/analitica').set(conToken(admin))).status).toBe(
        405,
      );
    });

    it('rutas de reportes inexistentes responden 404', async () => {
      expect((await get('/api/v1/reportes/inventado')).status).toBe(404);
    });
  });

  describe('validación de parámetros', () => {
    it.each([
      ['fecha con formato inválido', 'desde=22-11-2026'],
      ['fecha inexistente', 'desde=2026-13-45'],
      ['rango invertido', 'desde=2026-12-01&hasta=2026-01-01'],
      ['productor no numérico', 'productor=abc'],
    ])('%s responde 400', async (_nombre, consulta) => {
      for (const ruta of ['analitica', 'balance', 'balance-bodega']) {
        const r = await get(`/api/v1/reportes/${ruta}?${consulta}`);
        expect(r.status).toBe(400);
      }
    });

    it.each(['agruparPor=trimestre', 'proyeccion=500', 'proyeccion=-1'])(
      'la analítica rechaza %s con 400',
      async (consulta) => {
        expect((await get(`/api/v1/reportes/analitica?${consulta}`)).status).toBe(400);
      },
    );

    it('un tipo de reporte inválido en la exportación responde 400', async () => {
      expect((await get('/api/v1/reportes/exportar/pdf?reporte=otro')).status).toBe(400);
    });
  });

  describe('GET /api/v1/reportes/balance', () => {
    it('consolida ventas, inventario y liquidaciones', async () => {
      const r = await get(`/api/v1/reportes/balance?${filtro}`);
      expect(r.status).toBe(200);
      expect(r.body.ventas).toMatchObject({
        transacciones: 3,
        cajas: 15,
        total: 1250,
        ticketPromedio: 416.67,
      });
      expect(r.body.ventas.porTipoPago).toEqual([
        { tipoPago: 'contado', transacciones: 2, total: 850 },
        { tipoPago: 'credito', transacciones: 1, total: 400 },
      ]);
      expect(r.body.inventario).toMatchObject({
        cajasRecibidas: 30,
        cajasVendidas: 15,
        cajasDisponibles: 15,
        toneladasRecibidas: 1.5,
        toneladasVendidas: 0.75,
        rotacionPorcentaje: 50,
      });
      expect(r.body.inventario.entradasPorEstado).toEqual([
        { estado: 'En_Anden', entradas: 1 },
        { estado: 'Liquidada_Productor', entradas: 1 },
      ]);
      expect(r.body.liquidaciones).toMatchObject({
        cantidad: 1,
        totalBruto: 1000,
        comision: 100,
        mermas: 50,
        anticipos: 150,
        descuentos: 300,
        totalNeto: 700,
      });
    });

    it('filtra por producto', async () => {
      const r = await get(`/api/v1/reportes/balance?${filtro}&producto=${productoB}`);
      expect(r.body.ventas).toMatchObject({ transacciones: 1, cajas: 5, total: 250 });
      expect(r.body.inventario).toMatchObject({ cajasRecibidas: 20, cajasVendidas: 5 });
    });

    it('filtra por rango de fechas en la zona horaria de la bodega', async () => {
      const hoyMismo = await get(`/api/v1/reportes/balance?${filtro}&desde=${hoy}&hasta=${hoy}`);
      expect(hoyMismo.body.ventas.transacciones).toBe(3);
      expect(hoyMismo.body.periodo).toEqual({ desde: hoy, hasta: hoy });

      const antiguo = await get(
        `/api/v1/reportes/balance?${filtro}&desde=2000-01-01&hasta=2000-01-31`,
      );
      expect(antiguo.body.ventas).toMatchObject({ transacciones: 0, total: 0, ticketPromedio: 0 });
      expect(antiguo.body.inventario.cajasRecibidas).toBe(0);
    });

    it('un productor sin movimientos devuelve todo en cero', async () => {
      const vacio = await crearProductor(admin);
      const r = await get(`/api/v1/reportes/balance?productor=${vacio}`);
      expect(r.status).toBe(200);
      expect(r.body.ventas.total).toBe(0);
      expect(r.body.liquidaciones.cantidad).toBe(0);
    });
  });

  describe('GET /api/v1/reportes/balance-bodega', () => {
    it('reporta toneladas recibidas vs vendidas, comisión neta y margen de merma', async () => {
      const r = await get(`/api/v1/reportes/balance-bodega?${filtro}`);
      expect(r.status).toBe(200);
      expect(r.body.comisionPorcentaje).toBe(10);
      expect(r.body.volumen).toEqual({
        toneladasRecibidas: 1.5,
        toneladasVendidas: 0.75,
        toneladasDisponibles: 0.75,
        rotacionPorcentaje: 50,
        lotesSinPeso: 0,
      });
      expect(r.body.resumen).toEqual({
        ventaBruta: 1250,
        ingresoEstimadoBodega: 125,
        comisionNeta: 100, // lo cobrado en la liquidación de la entrada 1
        comisionPorLiquidar: 25, // 10 % de los 250 vendidos de la entrada 2, aún sin liquidar
        mermaTotal: 50,
        margenMermaPorcentaje: 5, // 50 de merma sobre 1 000 brutos liquidados
        netoLiquidadoProductores: 700,
      });
      expect(r.body.porProductor).toEqual([
        {
          productorId,
          productor: expect.any(String),
          cajasRecibidas: 30,
          cajasVendidas: 15,
          toneladasRecibidas: 1.5,
          toneladasVendidas: 0.75,
          ventaBruta: 1250,
          comisionEstimada: 125,
          comisionLiquidada: 100,
          mermaMonto: 50,
          margenMermaPorcentaje: 5,
          netoLiquidado: 700,
        },
      ]);
      expect(r.body.porProducto).toEqual([
        {
          productoId: productoA,
          producto: expect.any(String),
          cajasRecibidas: 10,
          toneladasRecibidas: 0.5,
          cajasVendidas: 10,
          toneladasVendidas: 0.5,
          ventaBruta: 1000,
          precioPromedio: 100,
          comisionEstimada: 100,
          mermaMonto: 50,
          margenMermaPorcentaje: 5,
        },
        {
          productoId: productoB,
          producto: expect.any(String),
          cajasRecibidas: 20,
          toneladasRecibidas: 1,
          cajasVendidas: 5,
          toneladasVendidas: 0.25,
          ventaBruta: 250,
          precioPromedio: 50,
          comisionEstimada: 25,
          mermaMonto: 0,
          margenMermaPorcentaje: 0,
        },
      ]);
    });

    it('reparte la merma de una entrada entre sus productos según lo que vendió cada uno', async () => {
      const otro = await crearProductor(admin);
      const r1 = await api()
        .post('/api/v1/entradas')
        .set(conToken(admin))
        .send({
          productorId: otro,
          lotes: [
            { productoId: productoA, cantidadCajas: 10, pesoKg: 500, precioUnitario: 100 },
            { productoId: productoB, cantidadCajas: 10, pesoKg: 200, precioUnitario: 100 },
          ],
        });
      expect(r1.status).toBe(201);
      const lotes = (r1.body as { lotes: Array<{ id: number; productoId: number }> }).lotes;
      const loteA = lotes.find((l) => l.productoId === productoA)?.id as number;
      const loteB = lotes.find((l) => l.productoId === productoB)?.id as number;
      await vender(admin, loteA, 6, 'contado'); // 600
      await vender(admin, loteB, 2, 'contado'); // 200
      const liq = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: (r1.body as { id: number }).id, mermas: 80, anticipos: 0 });
      expect(liq.status).toBe(201);

      const r = await get(`/api/v1/reportes/balance-bodega?productor=${otro}`);
      expect(r.status).toBe(200);
      const porProducto = new Map(
        (
          r.body.porProducto as Array<{
            productoId: number;
            mermaMonto: number;
            margenMermaPorcentaje: number;
            toneladasVendidas: number;
          }>
        ).map((f) => [f.productoId, f]),
      );
      // Brutos: A 600 y B 200 (total 800). Merma de 80: A recibe 60 y B recibe 20.
      expect(porProducto.get(productoA)).toMatchObject({
        mermaMonto: 60,
        margenMermaPorcentaje: 10,
        toneladasVendidas: 0.3,
      });
      expect(porProducto.get(productoB)).toMatchObject({
        mermaMonto: 20,
        margenMermaPorcentaje: 10,
        toneladasVendidas: 0.04,
      });
      expect(r.body.resumen.mermaTotal).toBe(80);
      expect(r.body.resumen.margenMermaPorcentaje).toBe(10);
      // Lo repartido entre productos suma lo liquidado
      const repartido = [...porProducto.values()].reduce((a, f) => a + f.mermaMonto, 0);
      expect(repartido).toBe(80);
    });

    it('cuenta los lotes sin peso registrado y no inventa toneladas', async () => {
      const sinPeso = await crearProductor(admin);
      const e = await crearEntradaConLote(admin, sinPeso, productoA, 10, 100); // sin pesoKg
      await vender(admin, e.lotes[0].id, 3, 'contado');
      const r = await get(`/api/v1/reportes/balance-bodega?productor=${sinPeso}`);
      expect(r.body.volumen).toEqual({
        toneladasRecibidas: 0,
        toneladasVendidas: 0,
        toneladasDisponibles: 0,
        rotacionPorcentaje: 0,
        lotesSinPeso: 1,
      });
      expect(r.body.resumen.ventaBruta).toBe(300);
    });
  });

  describe('GET /api/v1/reportes/analitica (Worker Threads)', () => {
    it('calcula la estadística en un hilo trabajador', async () => {
      const r = await get(`/api/v1/reportes/analitica?${filtro}&agruparPor=dia`);
      expect(r.status).toBe(200);
      const { analitica, meta } = r.body;

      expect(analitica.resumen).toMatchObject({
        transacciones: 3,
        cajas: 15,
        total: 1250,
        ticketPromedio: 416.67,
        mediana: 400,
        minimo: 250,
        maximo: 600,
      });
      expect(analitica.serie).toHaveLength(1);
      expect(analitica.serie[0]).toMatchObject({ periodo: hoy, transacciones: 3, total: 1250 });
      expect(analitica.porProducto.map((p: { clase: string }) => p.clase)).toEqual(['A', 'B']);
      expect(analitica.porProducto[0]).toMatchObject({ participacion: 80, acumulada: 80 });
      expect(analitica.porTipoPago).toHaveLength(2);
      expect(analitica.porProductor).toHaveLength(1);
      expect(analitica.tendencia).toBeNull(); // un solo día: no hay tendencia que ajustar

      expect(meta.procesadoEnWorker).toBe(true);
      expect(meta.hiloPrincipal).toBe(0);
      expect(meta.hiloTrabajador).toBeGreaterThan(0);
      expect(meta.ventasProcesadas).toBe(3);
      expect(r.body.parametros).toMatchObject({ agruparPor: 'dia', periodosProyeccion: 7 });
    });

    it('sirve la segunda consulta idéntica desde la caché y recalcula tras una venta nueva', async () => {
      const ruta = `/api/v1/reportes/analitica?${filtro}&agruparPor=mes&proyeccion=0`;
      const primera = await get(ruta);
      const segunda = await get(ruta);
      expect(primera.body.meta.cache).toBe('miss');
      expect(segunda.body.meta.cache).toBe('hit');
      expect(segunda.body.analitica).toEqual(primera.body.analitica);

      // Una venta nueva invalida la caché y el reporte refleja el cambio
      expect((await vender(admin, lote2, 2, 'contado')).status).toBe(201);
      const tercera = await get(ruta);
      expect(tercera.body.meta.cache).toBe('miss');
      expect(tercera.body.analitica.resumen).toMatchObject({ transacciones: 4, total: 1350 });
    });

    it('con un periodo sin ventas devuelve estructuras vacías (no falla)', async () => {
      const r = await get(`/api/v1/reportes/analitica?${filtro}&desde=2000-01-01&hasta=2000-01-02`);
      expect(r.status).toBe(200);
      expect(r.body.analitica.resumen).toMatchObject({ transacciones: 0, total: 0 });
      expect(r.body.analitica.serie).toEqual([]);
      expect(r.body.meta.ventasProcesadas).toBe(0);
    });
  });

  describe('exportación', () => {
    it('genera un Excel con las hojas del reporte completo', async () => {
      const r = await get(`/api/v1/reportes/exportar/excel?${filtro}`).buffer(true).parse(binario);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('spreadsheetml.sheet');
      expect(r.headers['content-disposition']).toMatch(
        /^attachment; filename="reporte-completo-\d{8}\.xlsx"$/,
      );
      const bytes = r.body as Buffer;
      expect(bytes.subarray(0, 2).toString()).toBe('PK'); // un .xlsx es un zip

      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(bytes as unknown as ArrayBuffer);
      expect(libro.worksheets.map((h) => h.name)).toEqual([
        'Resumen',
        'Balance',
        'Balance bodega',
        'Analítica',
      ]);
      const celdas: unknown[] = [];
      libro.getWorksheet('Resumen')?.eachRow((fila) => celdas.push(...(fila.values as unknown[])));
      expect(celdas).toContain('Total vendido');
      expect(celdas).toContain(1350); // 1250 + la venta de 2 cajas del caso anterior
    });

    it('permite exportar solo un reporte', async () => {
      const r = await get(`/api/v1/reportes/exportar/excel?${filtro}&reporte=balance-bodega`)
        .buffer(true)
        .parse(binario);
      expect(r.status).toBe(200);
      const libro = new ExcelJS.Workbook();
      await libro.xlsx.load(r.body as unknown as ArrayBuffer);
      expect(libro.worksheets.map((h) => h.name)).toEqual(['Resumen', 'Balance bodega']);
    });

    it('genera un PDF válido', async () => {
      const r = await get(`/api/v1/reportes/exportar/pdf?${filtro}`).buffer(true).parse(binario);
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toBe('application/pdf');
      expect(r.headers['content-disposition']).toMatch(/\.pdf"$/);
      const bytes = r.body as Buffer;
      expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
      expect(bytes.subarray(-10).toString()).toContain('%%EOF');
      expect(bytes.length).toBeGreaterThan(1500);
    });

    it('exporta aunque no haya datos en el periodo', async () => {
      const r = await get(
        `/api/v1/reportes/exportar/pdf?${filtro}&desde=2000-01-01&hasta=2000-01-02`,
      )
        .buffer(true)
        .parse(binario);
      expect(r.status).toBe(200);
      expect((r.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });
  });

  it('el pool crea hilos bajo demanda y no supera su tamaño', () => {
    const estado = procesadorReportes.estado();
    expect(estado).not.toBeNull();
    expect(estado?.creados).toBeGreaterThan(0);
    expect(estado?.creados).toBeLessThanOrEqual(estado?.tamano ?? 0);
    expect(estado?.fallidas).toBe(0);
  });
});
