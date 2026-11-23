import { proyeccion } from '../../src/composition';
import { PostgresClient } from '../../src/infrastructure/database/PostgresClient';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { crearEntradaConLote, crearProducto, crearProductor } from '../helpers/fixtures';
import { conToken, tokenDeRol } from '../helpers/usuarios';

interface Audit {
  id: number;
  usuarioId: number | null;
  ip: string | null;
  entidad: string;
  entidadId: number;
  accion: string;
  estadoPrevio: Record<string, unknown> | null;
  estadoPosterior: Record<string, unknown> | null;
  creadoEn: string;
}
interface Evento {
  id: number;
  tipo: string;
  agregado: string;
  agregadoId: number;
  datos: Record<string, unknown>;
  usuarioId: number | null;
}
interface Fila {
  entradaId: number;
  estado: string;
  totalLotes: number;
  totalCajas: number;
  cajasVendidas: number;
  cajasDisponibles: number;
  totalVendido: number;
  productorNombre: string;
}
interface Pagina<T> {
  data: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

describe('Auditoría inmutable, eventos y CQRS (e3.2)', () => {
  let admin: string;
  let adminId: number;
  let cajero: string;
  let anden: string;
  let productor: string;
  let productorId: number;
  let productoId: number;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    cajero = await tokenDeRol('cajero_bascula');
    anden = await tokenDeRol('encargado_anden');
    productor = await tokenDeRol('productor');
    const yo = await api().get('/api/v1/auth/me').set(conToken(admin));
    adminId = (yo.body as { usuario: { id: number } }).usuario.id;
    productorId = await crearProductor(admin);
    productoId = await crearProducto(admin);
  });

  afterAll(detenerServidor);

  const auditoria = async (consulta: string): Promise<Pagina<Audit>> =>
    (await api().get(`/api/v1/audit-logs${consulta}`).set(conToken(admin))).body as Pagina<Audit>;
  const eventos = async (consulta: string): Promise<Pagina<Evento>> =>
    (await api().get(`/api/v1/eventos${consulta}`).set(conToken(admin))).body as Pagina<Evento>;
  const filas = async (consulta: string): Promise<Pagina<Fila>> =>
    (await api().get(`/api/v1/proyecciones/entradas${consulta}`).set(conToken(admin)))
      .body as Pagina<Fila>;
  const totalAuditoria = async (): Promise<number> => (await auditoria('?limit=1')).total;
  const db = () => PostgresClient.obtener();

  describe('seguridad', () => {
    it.each(['/api/v1/audit-logs', '/api/v1/eventos', '/api/v1/proyecciones/entradas'])(
      'GET %s sin token responde 401',
      async (ruta) => {
        expect((await api().get(ruta)).status).toBe(401);
      },
    );

    it.each(['/api/v1/audit-logs', '/api/v1/eventos'])(
      'GET %s solo lo ve el administrador (403 para los demás roles)',
      async (ruta) => {
        for (const token of [cajero, anden, productor]) {
          expect((await api().get(ruta).set(conToken(token))).status).toBe(403);
        }
        expect((await api().get(ruta).set(conToken(admin))).status).toBe(200);
      },
    );

    it('la proyección la ven administrador, báscula y andén, pero no el productor', async () => {
      const ruta = '/api/v1/proyecciones/entradas';
      expect((await api().get(ruta).set(conToken(cajero))).status).toBe(200);
      expect((await api().get(ruta).set(conToken(anden))).status).toBe(200);
      expect((await api().get(ruta).set(conToken(productor))).status).toBe(403);
    });

    it.each(['post', 'put', 'patch', 'delete'] as const)(
      'la bitácora y los eventos no se modifican por la API (%s → 405)',
      async (metodo) => {
        for (const ruta of ['/api/v1/audit-logs', '/api/v1/eventos']) {
          const r = await api()[metodo](ruta).set(conToken(admin)).send({});
          expect(r.status).toBe(405);
          expect(r.headers.allow).toBe('GET');
        }
      },
    );

    it('valida los parámetros de consulta (400)', async () => {
      for (const consulta of ['?limit=0', '?page=abc', '?entidadId=-4', '?desde=ayer']) {
        const r = await api().get(`/api/v1/audit-logs${consulta}`).set(conToken(admin));
        expect(r.status).toBe(400);
      }
      const e = await api().get('/api/v1/eventos?limit=1000').set(conToken(admin));
      expect(e.status).toBe(400);
    });
  });

  describe('bitácora de auditoría y eventos', () => {
    it('registrar una entrada deja auditoría (usuario, IP, hora) y un evento', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const { data } = await auditoria(`?entidad=EntradaConsignacion&entidadId=${entrada.id}`);
      expect(data).toHaveLength(1);
      expect(data[0]).toMatchObject({
        entidad: 'EntradaConsignacion',
        entidadId: entrada.id,
        accion: 'CREAR',
        usuarioId: adminId,
        estadoPrevio: null,
        estadoPosterior: { estado: 'En_Anden', productorId, lotes: 1 },
      });
      expect(data[0]!.ip).toBeTruthy();
      expect(Date.now() - new Date(data[0]!.creadoEn).getTime()).toBeLessThan(60_000);

      const ev = await eventos(`?tipo=entrada.registrada&agregadoId=${entrada.id}`);
      expect(ev.data).toHaveLength(1);
      expect(ev.data[0]).toMatchObject({
        agregado: 'EntradaConsignacion',
        usuarioId: adminId,
        datos: { entradaId: entrada.id, productorId, lotes: 1, totalCajas: 10 },
      });
    });

    it('cada cambio de estado guarda el estado previo y el posterior', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const url = `/api/v1/entradaconsignaciones/${entrada.id}`;
      await api().patch(`${url}/pesada_aprobada`).set(conToken(cajero)).send({});
      await api().patch(`${url}/en_venta_bodega`).set(conToken(anden)).send({});

      const { data } = await auditoria(
        `?entidad=EntradaConsignacion&entidadId=${entrada.id}&accion=CAMBIAR_ESTADO`,
      );
      // más reciente primero
      expect(data.map((a) => [a.estadoPrevio?.estado, a.estadoPosterior?.estado])).toEqual([
        ['Pesada_Aprobada', 'En_Venta_Bodega'],
        ['En_Anden', 'Pesada_Aprobada'],
      ]);
      expect(data.map((a) => a.usuarioId).sort()).toHaveLength(2);

      const ev = await eventos(`?tipo=entrada.estado_cambiado&agregadoId=${entrada.id}`);
      expect(ev.data.map((e) => e.datos.estadoNuevo)).toEqual([
        'En_Venta_Bodega',
        'Pesada_Aprobada',
      ]);
    });

    it('una venta y una liquidación quedan auditadas', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const venta = await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: entrada.lotes[0]!.id, cantidadCajas: 4, tipoPago: 'contado' });
      expect(venta.status).toBe(201);
      const ventaId = (venta.body as { id: number }).id;
      const liq = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: entrada.id });
      expect(liq.status).toBe(201);

      const v = await auditoria(`?entidad=VentaMayoreo&entidadId=${ventaId}`);
      expect(v.data[0]).toMatchObject({
        accion: 'CREAR',
        usuarioId: (await api().get('/api/v1/auth/me').set(conToken(cajero))).body.usuario.id,
        estadoPosterior: { tarimaLoteId: entrada.lotes[0]!.id, cantidadCajas: 4, total: 400 },
      });
      const l = await auditoria(`?entidad=LiquidacionProductor`);
      expect(l.data[0]).toMatchObject({ accion: 'CREAR', usuarioId: adminId });
      const cambio = await auditoria(
        `?entidad=EntradaConsignacion&entidadId=${entrada.id}&accion=CAMBIAR_ESTADO`,
      );
      expect(cambio.data[0]).toMatchObject({
        estadoPrevio: { estado: 'En_Anden' },
        estadoPosterior: { estado: 'Liquidada_Productor' },
      });
      const tipos = (await eventos(`?limit=50`)).data.map((e) => e.tipo);
      expect(tipos).toEqual(expect.arrayContaining(['venta.registrada', 'liquidacion.registrada']));
    });

    it('una operación rechazada (409/422) no deja rastro en la bitácora', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 5);
      const antes = await totalAuditoria();
      const eventosAntes = (await eventos('?limit=1')).total;

      const stock = await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: entrada.lotes[0]!.id, cantidadCajas: 99, tipoPago: 'contado' });
      expect(stock.status).toBe(409);
      const salto = await api()
        .patch(`/api/v1/entradaconsignaciones/${entrada.id}/vendida_total`)
        .set(conToken(admin))
        .send({});
      expect(salto.status).toBe(422);
      const sinVentas = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: entrada.id });
      expect(sinVentas.status).toBe(422);

      expect(await totalAuditoria()).toBe(antes);
      expect((await eventos('?limit=1')).total).toBe(eventosAntes);
    });

    it('pagina y filtra por fechas y usuario', async () => {
      const pagina = await auditoria('?page=1&limit=2');
      expect(pagina).toMatchObject({ page: 1, limit: 2 });
      expect(pagina.data.length).toBeLessThanOrEqual(2);
      expect(pagina.totalPages).toBe(Math.ceil(pagina.total / 2));
      const ids = pagina.data.map((a) => a.id);
      expect([...ids].sort((a, b) => b - a)).toEqual(ids);

      const futuro = await auditoria('?desde=2999-01-01');
      expect(futuro.total).toBe(0);
      const mios = await auditoria(`?usuarioId=${adminId}&limit=100`);
      expect(mios.data.every((a) => a.usuarioId === adminId)).toBe(true);
      // un día de margen: el filtro usa la zona horaria de la base de datos
      const ayer = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
      expect((await auditoria(`?desde=${ayer}`)).total).toBeGreaterThan(0);
      expect((await auditoria('?hasta=2000-01-01')).total).toBe(0);
      expect((await auditoria('?hasta=2999-12-31')).total).toBeGreaterThan(0);
    });
  });

  describe('inmutabilidad en la base de datos', () => {
    it.each(['audit_logs', 'eventos_dominio'])(
      '%s rechaza UPDATE, DELETE y TRUNCATE incluso por SQL directo',
      async (tabla) => {
        await crearEntradaConLote(admin, productorId, productoId, 1);
        await expect(db().query(`UPDATE ${tabla} SET creado_en = creado_en`)).rejects.toThrow(
          /Registro inmutable/,
        );
        await expect(db().query(`DELETE FROM ${tabla}`)).rejects.toThrow(/Registro inmutable/);
        await expect(db().query(`TRUNCATE ${tabla}`)).rejects.toThrow(/Registro inmutable/);
        const { rows } = await db().query<{ n: string }>(`SELECT count(*) AS n FROM ${tabla}`);
        expect(Number(rows[0]?.n)).toBeGreaterThan(0);
      },
    );
  });

  describe('modelo de lectura (CQRS)', () => {
    it('refleja la entrada, sus ventas y su liquidación sin joins en la consulta', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const buscar = async (): Promise<Fila | undefined> =>
        (await filas('?limit=100')).data.find((f) => f.entradaId === entrada.id);

      expect(await buscar()).toMatchObject({
        estado: 'En_Anden',
        totalLotes: 1,
        totalCajas: 10,
        cajasVendidas: 0,
        cajasDisponibles: 10,
        totalVendido: 0,
      });

      await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: entrada.lotes[0]!.id, cantidadCajas: 4, tipoPago: 'contado' });
      expect(await buscar()).toMatchObject({
        cajasVendidas: 4,
        cajasDisponibles: 6,
        totalVendido: 400,
      });

      await api()
        .patch(`/api/v1/entradaconsignaciones/${entrada.id}/pesada_aprobada`)
        .set(conToken(cajero))
        .send({});
      expect((await buscar())?.estado).toBe('Pesada_Aprobada');

      await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: entrada.id });
      expect((await buscar())?.estado).toBe('Liquidada_Productor');
      expect((await buscar())?.productorNombre).toMatch(/Productor de prueba/);
    });

    it('filtra por estado y productor, y pagina', async () => {
      const liquidadas = await filas('?estado=Liquidada_Productor&limit=100');
      expect(liquidadas.total).toBeGreaterThan(0);
      expect(liquidadas.data.every((f) => f.estado === 'Liquidada_Productor')).toBe(true);
      const delProductor = await filas(`?productor=${productorId}&limit=100`);
      expect(delProductor.total).toBeGreaterThan(0);
      const una = await filas('?page=1&limit=1');
      expect(una.data).toHaveLength(1);
      expect(
        (await api().get('/api/v1/proyecciones/entradas?estado=').set(conToken(admin))).status,
      ).toBe(400);
    });

    it('se puede reconstruir desde el modelo de escritura', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 7);
      await db().query('DELETE FROM proyeccion_entradas WHERE entrada_id = $1', [entrada.id]);
      expect((await filas('?limit=100')).data.some((f) => f.entradaId === entrada.id)).toBe(false);

      await proyeccion.reconstruir();
      const fila = (await filas('?limit=100')).data.find((f) => f.entradaId === entrada.id);
      expect(fila).toMatchObject({ totalCajas: 7, cajasDisponibles: 7, estado: 'En_Anden' });
    });
  });
});
