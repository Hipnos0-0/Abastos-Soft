import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';
import { crearEntradaConLote, crearProducto, crearProductor } from '../helpers/fixtures';

interface Pagina {
  total: number;
  data: Array<Record<string, unknown>>;
}

describe('Operaciones transaccionales (e2.2)', () => {
  let admin: string;
  let anden: string;
  let cajero: string;
  let productorToken: string;
  let productorId: number;
  let productoId: number;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    anden = await tokenDeRol('encargado_anden');
    cajero = await tokenDeRol('cajero_bascula');
    productorToken = await tokenDeRol('productor');
    productorId = await crearProductor(admin);
    productoId = await crearProducto(admin);
  });

  afterAll(detenerServidor);

  const vender = (token: string, tarimaLoteId: number, cantidadCajas: number, extra = {}) =>
    api()
      .post('/api/v1/ventas-mayoreo')
      .set(conToken(token))
      .send({ tarimaLoteId, cantidadCajas, tipoPago: 'contado', ...extra });

  const totalDe = async (ruta: string): Promise<number> => {
    const r = await api().get(ruta).set(conToken(admin));
    return (r.body as Pagina).total;
  };

  describe('seguridad y validación de contratos', () => {
    it.each(['/api/v1/entradas', '/api/v1/ventas-mayoreo', '/api/v1/liquidaciones'])(
      'POST %s sin token responde 401',
      async (ruta) => {
        expect((await api().post(ruta).send({})).status).toBe(401);
      },
    );

    it('rechaza con 403 a roles sin permiso', async () => {
      expect(
        (await api().post('/api/v1/entradas').set(conToken(productorToken)).send({})).status,
      ).toBe(403);
      expect((await vender(anden, 1, 1)).status).toBe(403);
      expect(
        (await api().post('/api/v1/liquidaciones').set(conToken(cajero)).send({})).status,
      ).toBe(403);
    });

    it('responde 400 con detalle por campo cuando el cuerpo es inválido', async () => {
      const r = await api().post('/api/v1/entradas').set(conToken(admin)).send({});
      expect(r.status).toBe(400);
      expect((r.body as { detalles: unknown[] }).detalles.length).toBeGreaterThan(0);
    });

    it('rechaza campos desconocidos (asignación masiva) con 400', async () => {
      const r = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: 1, totalNeto: 999999 });
      expect(r.status).toBe(400);
    });

    it('rechaza cantidades inválidas y comisiones fuera de rango con 400', async () => {
      expect((await vender(admin, 1, 0)).status).toBe(400);
      expect((await vender(admin, 1, 1.5)).status).toBe(400);
      const r = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: 1, comisionPorcentaje: 150 });
      expect(r.status).toBe(400);
    });
  });

  describe('POST /api/v1/entradas', () => {
    it('crea la entrada con sus lotes en una sola operación (201)', async () => {
      const r = await api()
        .post('/api/v1/entradas')
        .set(conToken(anden))
        .send({
          productorId,
          observaciones: 'Camión 12',
          lotes: [
            { productoId, cantidadCajas: 40, precioUnitario: 180.5, frescura: 4 },
            { productoId, cantidadCajas: 20 },
          ],
        });
      expect(r.status).toBe(201);
      const cuerpo = r.body as {
        estado: string;
        lotes: Array<{ productorId: number; frescura: number }>;
      };
      expect(cuerpo.estado).toBe('En_Anden');
      expect(cuerpo.lotes).toHaveLength(2);
      expect(cuerpo.lotes[0]).toMatchObject({ productorId, frescura: 4 });
      expect(cuerpo.lotes[1].frescura).toBe(3);
    });

    it('responde 422 si el productor no existe y no deja nada guardado', async () => {
      const antes = await totalDe('/api/v1/entradaconsignaciones');
      const r = await api()
        .post('/api/v1/entradas')
        .set(conToken(admin))
        .send({ productorId: 999999, lotes: [{ productoId, cantidadCajas: 1 }] });
      expect(r.status).toBe(422);
      expect(await totalDe('/api/v1/entradaconsignaciones')).toBe(antes);
    });

    it('revierte toda la entrada (rollback) si un lote falla', async () => {
      const otroProductor = await crearProductor(admin);
      const r = await api()
        .post('/api/v1/entradas')
        .set(conToken(admin))
        .send({
          productorId: otroProductor,
          lotes: [
            { productoId, cantidadCajas: 5 },
            { productoId: 999999, cantidadCajas: 5 }, // producto inexistente
          ],
        });
      expect(r.status).toBe(422);
      expect(await totalDe(`/api/v1/entradaconsignaciones?productor=${otroProductor}`)).toBe(0);
      expect(await totalDe(`/api/v1/lotes?productor=${otroProductor}`)).toBe(0);
    });
  });

  describe('POST /api/v1/ventas-mayoreo', () => {
    it('registra la venta, calcula el total y reporta las cajas restantes (201)', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10, 180.5);
      const r = await vender(cajero, entrada.lotes[0].id, 4, { clienteNombre: 'Abarrotes López' });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ total: 722, cajasRestantes: 6, tipoPago: 'contado' });
    });

    it('usa el precio indicado en la venta en lugar del precio del lote', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10, 100);
      const r = await vender(admin, entrada.lotes[0].id, 2, { precioUnitario: 150 });
      expect(r.status).toBe(201);
      expect((r.body as { total: number }).total).toBe(300);
    });

    it('responde 404 si el lote no existe', async () => {
      expect((await vender(admin, 999999, 1)).status).toBe(404);
    });

    it('responde 422 si el lote no tiene precio y no se envía uno', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 5, null);
      expect((await vender(admin, entrada.lotes[0].id, 1)).status).toBe(422);
    });

    it('responde 409 al intentar vender más cajas de las que hay', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const lote = entrada.lotes[0].id;
      expect((await vender(admin, lote, 8)).status).toBe(201);
      const r = await vender(admin, lote, 3);
      expect(r.status).toBe(409);
      expect((r.body as { detalles: { disponibles: number } }).detalles.disponibles).toBe(2);
      expect((await vender(admin, lote, 2)).status).toBe(201);
    });

    it('la ruta CRUD /ventamayoreos también respeta el stock', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 3);
      const r = await api().post('/api/v1/ventamayoreos').set(conToken(admin)).send({
        tarimaLoteId: entrada.lotes[0].id,
        cantidadCajas: 4,
        precioUnitario: 10,
        tipoPago: 'credito',
      });
      expect(r.status).toBe(409);
    });

    it('nunca vende más de lo disponible con peticiones simultáneas', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const lote = entrada.lotes[0].id;
      const respuestas = await Promise.all(
        Array.from({ length: 25 }, () => vender(admin, lote, 1)),
      );
      const estados = respuestas.map((r) => r.status);
      expect(estados.filter((s) => s === 201)).toHaveLength(10);
      expect(estados.filter((s) => s === 409)).toHaveLength(15);
      expect(await totalDe(`/api/v1/ventamayoreos?lote=${lote}&limit=100`)).toBe(10);
    });

    it('con cantidades mayores atiende una sola venta que cabe en el stock', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 5);
      const respuestas = await Promise.all(
        Array.from({ length: 3 }, () => vender(admin, entrada.lotes[0].id, 3)),
      );
      const estados = respuestas.map((r) => r.status).sort();
      expect(estados).toEqual([201, 409, 409]);
    });

    it('la lista en caché refleja la venta recién registrada', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const lote = entrada.lotes[0].id;
      const ruta = `/api/v1/ventamayoreos?lote=${lote}`;
      expect(await totalDe(ruta)).toBe(0); // queda en caché
      await vender(admin, lote, 1);
      expect(await totalDe(ruta)).toBe(1); // la invalidación descartó la lista vieja
    });
  });

  describe('POST /api/v1/liquidaciones', () => {
    async function entradaVendida(cajasVendidas = 10) {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10, 100);
      await vender(admin, entrada.lotes[0].id, cajasVendidas);
      return entrada;
    }

    const liquidar = (entradaId: number, extra = {}) =>
      api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId, ...extra });

    it('descuenta comisión de bodega, mermas y anticipos (201)', async () => {
      const entrada = await entradaVendida(); // se vendieron 1000
      const r = await liquidar(entrada.id, { mermas: 50, anticipos: 150 });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({
        totalBruto: 1000,
        comisionPorcentaje: 10,
        comision: 100,
        mermas: 50,
        anticipos: 150,
        descuentos: 300,
        totalNeto: 700,
        productorId,
      });
      const lista = await api()
        .get(`/api/v1/entradaconsignaciones/${entrada.id}`)
        .set(conToken(admin));
      expect((lista.body as { estado: string }).estado).toBe('Liquidada_Productor');
    });

    it('permite cambiar la comisión en cada liquidación', async () => {
      const entrada = await entradaVendida();
      const r = await liquidar(entrada.id, { comisionPorcentaje: 5 });
      expect(r.status).toBe(201);
      expect(r.body).toMatchObject({ comisionPorcentaje: 5, comision: 50, totalNeto: 950 });
    });

    it('responde 409 si la entrada ya fue liquidada', async () => {
      const entrada = await entradaVendida();
      expect((await liquidar(entrada.id)).status).toBe(201);
      expect((await liquidar(entrada.id)).status).toBe(409);
    });

    it('responde 409 si se intenta vender después de liquidar', async () => {
      const entrada = await entradaVendida(5);
      await liquidar(entrada.id);
      expect((await vender(admin, entrada.lotes[0].id, 1)).status).toBe(409);
    });

    it('responde 422 si los descuentos superan el total vendido y no guarda nada', async () => {
      const entrada = await entradaVendida(); // 1000 vendidos
      const r = await liquidar(entrada.id, { mermas: 600, anticipos: 400 });
      expect(r.status).toBe(422);
      expect(await totalDe(`/api/v1/liquidacionproductores?entrada=${entrada.id}`)).toBe(0);
      const estado = await api()
        .get(`/api/v1/entradaconsignaciones/${entrada.id}`)
        .set(conToken(admin));
      expect((estado.body as { estado: string }).estado).toBe('En_Anden');
    });

    it('responde 422 si la entrada no tiene ventas y 404 si no existe', async () => {
      const sinVentas = await crearEntradaConLote(admin, productorId, productoId, 10);
      expect((await liquidar(sinVentas.id)).status).toBe(422);
      expect((await liquidar(999999)).status).toBe(404);
    });

    it('con dos liquidaciones simultáneas solo se registra una', async () => {
      const entrada = await entradaVendida();
      const respuestas = await Promise.all([liquidar(entrada.id), liquidar(entrada.id)]);
      expect(respuestas.map((r) => r.status).sort()).toEqual([201, 409]);
      expect(await totalDe(`/api/v1/liquidacionproductores?entrada=${entrada.id}`)).toBe(1);
    });

    it('una venta simultánea nunca se pierde ni queda fuera de la liquidación', async () => {
      for (let i = 0; i < 5; i += 1) {
        const entrada = await entradaVendida(5); // 500 vendidos
        const [liquidacion, venta] = await Promise.all([
          liquidar(entrada.id),
          vender(admin, entrada.lotes[0].id, 1),
        ]);
        expect(liquidacion.status).toBe(201);
        const bruto = (liquidacion.body as { totalBruto: number }).totalBruto;
        if (venta.status === 201) {
          expect(bruto).toBe(600); // la venta entró antes y quedó incluida
        } else {
          expect(venta.status).toBe(409); // la liquidación cerró primero
          expect(bruto).toBe(500);
        }
      }
    });
  });
});
