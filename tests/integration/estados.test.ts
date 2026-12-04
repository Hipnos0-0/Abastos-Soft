import { colaNotificaciones } from '../../src/composition';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { esperarHasta } from '../helpers/esperar';
import { crearEntradaConLote, crearProducto, crearProductor } from '../helpers/fixtures';
import { conToken, tokenDeRol } from '../helpers/usuarios';

interface Notificacion {
  id: number;
  leida: boolean;
  tipo: string;
  datos: { entradaId: number; estadoNuevo: string } | null;
}
interface Pagina {
  data: Notificacion[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

describe('Máquina de estados y notificaciones (e3.1)', () => {
  let admin: string;
  let anden: string;
  let cajero: string;
  let productor: string;
  let productorId: number;
  let productoId: number;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    anden = await tokenDeRol('encargado_anden');
    cajero = await tokenDeRol('cajero_bascula');
    productor = await tokenDeRol('productor');
    productorId = await crearProductor(admin);
    productoId = await crearProducto(admin);
    colaNotificaciones.iniciarWorker();
  });

  afterAll(detenerServidor);

  const nueva = async (): Promise<number> =>
    (await crearEntradaConLote(admin, productorId, productoId, 10)).id;
  const ruta = (id: number, segmento: string): string =>
    `/api/v1/entradaconsignaciones/${id}/${segmento}`;
  const mover = (token: string, id: number, segmento: string) =>
    api().patch(ruta(id, segmento)).set(conToken(token)).send({});
  const estadoDe = async (id: number): Promise<string> => {
    const r = await api().get(`/api/v1/entradaconsignaciones/${id}`).set(conToken(admin));
    return (r.body as { estado: string }).estado;
  };
  const noLeidas = async (token: string): Promise<number> => {
    const r = await api().get('/api/v1/notificaciones/unread-count').set(conToken(token));
    return (r.body as { count: number }).count;
  };
  const bandeja = async (token: string, consulta = ''): Promise<Pagina> => {
    const r = await api().get(`/api/v1/notificaciones${consulta}`).set(conToken(token));
    return r.body as Pagina;
  };

  describe('seguridad y validación', () => {
    it.each(['estado', 'en_anden', 'pesada_aprobada', 'vendida_total', 'liquidada_productor'])(
      'PATCH .../%s sin token responde 401',
      async (segmento) => {
        expect((await api().patch(ruta(1, segmento)).send({})).status).toBe(401);
      },
    );

    it('token falso responde 401', async () => {
      const r = await api().patch(ruta(1, 'estado')).set('Authorization', 'Bearer falso').send({});
      expect(r.status).toBe(401);
    });

    it('un productor no puede mover entradas (403)', async () => {
      const id = await nueva();
      expect((await mover(productor, id, 'pesada_aprobada')).status).toBe(403);
      expect(await estadoDe(id)).toBe('En_Anden');
    });

    it('cada rol solo hace las transiciones que le tocan (403)', async () => {
      const id = await nueva();
      expect((await mover(anden, id, 'pesada_aprobada')).status).toBe(403); // la aprueba la báscula
      expect((await mover(cajero, id, 'pesada_aprobada')).status).toBe(200);
      expect((await mover(cajero, id, 'en_venta_bodega')).status).toBe(403); // la hace el andén
      expect((await mover(anden, id, 'en_venta_bodega')).status).toBe(200);
    });

    it('/estado rechaza estados inventados y campos extra (400)', async () => {
      const id = await nueva();
      const falso = await api()
        .patch(ruta(id, 'estado'))
        .set(conToken(admin))
        .send({ estado: 'CONFIRMADO' });
      expect(falso.status).toBe(400);
      const extra = await api()
        .patch(ruta(id, 'estado'))
        .set(conToken(admin))
        .send({ estado: 'Pesada_Aprobada', otro: 1 });
      expect(extra.status).toBe(400);
      const vacio = await api().patch(ruta(id, 'estado')).set(conToken(admin)).send({});
      expect(vacio.status).toBe(400);
      expect(await estadoDe(id)).toBe('En_Anden');
    });

    it('JSON inválido responde 400', async () => {
      const r = await api()
        .patch(ruta(1, 'estado'))
        .set(conToken(admin))
        .set('Content-Type', 'application/json')
        .send('{no es json');
      expect(r.status).toBe(400);
    });

    it('entrada inexistente o con id fuera de rango responde 404', async () => {
      expect((await mover(admin, 999_999, 'pesada_aprobada')).status).toBe(404);
      expect((await mover(admin, 99_999_999_999, 'pesada_aprobada')).status).toBe(404);
    });

    it('otros métodos no están permitidos en estas rutas', async () => {
      const r = await api().put(ruta(1, 'estado')).set(conToken(admin)).send({});
      expect([404, 405]).toContain(r.status);
    });
  });

  describe('transiciones', () => {
    it('recorre todo el flujo y termina liquidada', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 10);
      const id = entrada.id;
      const lote = entrada.lotes[0]!.id;

      const primera = await mover(cajero, id, 'pesada_aprobada');
      expect(primera.status).toBe(200);
      expect(primera.body).toMatchObject({
        id,
        estado: 'Pesada_Aprobada',
        estadoAnterior: 'En_Anden',
      });
      expect((await mover(anden, id, 'en_venta_bodega')).status).toBe(200);

      const venta = await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: lote, cantidadCajas: 4, tipoPago: 'contado' });
      expect(venta.status).toBe(201);

      expect((await mover(cajero, id, 'vendida_total')).status).toBe(200);

      // Liquidada exige una liquidación registrada
      const sinLiquidacion = await mover(admin, id, 'liquidada_productor');
      expect(sinLiquidacion.status).toBe(422);

      const liquidacion = await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: id });
      expect(liquidacion.status).toBe(201);
      expect(await estadoDe(id)).toBe('Liquidada_Productor');

      // Estado final: ya no se mueve
      expect((await mover(admin, id, 'en_anden')).status).toBe(422);
      expect((await mover(admin, id, 'liquidada_productor')).status).toBe(422);
    });

    it('/estado hace lo mismo que las rutas por estado', async () => {
      const id = await nueva();
      const r = await api()
        .patch(ruta(id, 'estado'))
        .set(conToken(admin))
        .send({ estado: 'Pesada_Aprobada' });
      expect(r.status).toBe(200);
      expect(await estadoDe(id)).toBe('Pesada_Aprobada');
    });

    it('rechaza saltos y retrocesos con 422 y explica qué sigue', async () => {
      const id = await nueva();
      const salto = await mover(admin, id, 'vendida_total');
      expect(salto.status).toBe(422);
      expect(salto.body).toMatchObject({
        detalles: { estadoActual: 'En_Anden', permitido: 'Pesada_Aprobada' },
      });

      await mover(admin, id, 'pesada_aprobada');
      expect((await mover(admin, id, 'en_anden')).status).toBe(422); // retroceso
      expect((await mover(admin, id, 'pesada_aprobada')).status).toBe(422); // repetir
      expect(await estadoDe(id)).toBe('Pesada_Aprobada');
    });

    it('el CRUD genérico ya no permite saltarse la máquina de estados', async () => {
      const id = await nueva();
      const r = await api()
        .patch(`/api/v1/entradaconsignaciones/${id}`)
        .set(conToken(admin))
        .send({ estado: 'Vendida_Total', observaciones: 'prueba' });
      expect(r.status).toBe(400); // campo no permitido: se rechaza en lugar de ignorarlo
      expect(await estadoDe(id)).toBe('En_Anden');
    });

    it('peticiones simultáneas: solo una aplica la transición', async () => {
      const id = await nueva();
      const respuestas = await Promise.all(
        Array.from({ length: 6 }, () => mover(admin, id, 'pesada_aprobada')),
      );
      const codigos = respuestas.map((r) => r.status).sort();
      expect(codigos).toEqual([200, 422, 422, 422, 422, 422]);
      expect(await estadoDe(id)).toBe('Pesada_Aprobada');
    });
  });

  describe('notificaciones asíncronas', () => {
    it('un cambio de estado genera notificaciones para los roles interesados', async () => {
      const id = await nueva();
      const antesAdmin = await noLeidas(admin);
      const antesCajero = await noLeidas(cajero);

      await mover(cajero, id, 'pesada_aprobada');
      await mover(anden, id, 'en_venta_bodega');

      await esperarHasta(async () => (await noLeidas(admin)) >= antesAdmin + 2);
      await esperarHasta(async () => (await noLeidas(cajero)) >= antesCajero + 1);

      const { data } = await bandeja(admin, '?limit=50');
      const propias = data.filter((n) => n.datos?.entradaId === id);
      expect(propias.map((n) => n.datos?.estadoNuevo).sort()).toEqual([
        'En_Venta_Bodega',
        'Pesada_Aprobada',
      ]);
      expect(propias.every((n) => n.tipo === 'entrada.estado')).toBe(true);
      // el productor no recibe avisos internos de bodega
      expect((await bandeja(productor)).total).toBe(0);
    });

    it('liquidar también notifica el paso a Liquidada_Productor', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 5);
      await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: entrada.lotes[0]!.id, cantidadCajas: 2, tipoPago: 'contado' });
      await api()
        .post('/api/v1/liquidaciones')
        .set(conToken(admin))
        .send({ entradaId: entrada.id });

      await esperarHasta(async () => {
        const { data } = await bandeja(admin, '?limit=100');
        return data.some(
          (n) => n.datos?.entradaId === entrada.id && n.datos.estadoNuevo === 'Liquidada_Productor',
        );
      });
    });

    it('lista paginada, filtro por leída, marcar una y marcar todas', async () => {
      const id = await nueva();
      await mover(admin, id, 'pesada_aprobada');
      await esperarHasta(async () => (await noLeidas(admin)) > 0);

      const pagina = await bandeja(admin, '?page=1&limit=1');
      expect(pagina).toMatchObject({ page: 1, limit: 1 });
      expect(pagina.data).toHaveLength(1);
      expect(pagina.total).toBeGreaterThanOrEqual(1);
      expect(pagina.totalPages).toBe(pagina.total);

      const antes = await noLeidas(admin);
      const primera = pagina.data[0]!;
      const marcada = await api()
        .patch(`/api/v1/notificaciones/${primera.id}/leida`)
        .set(conToken(admin));
      expect(marcada.status).toBe(200);
      expect((marcada.body as Notificacion).leida).toBe(true);
      expect(await noLeidas(admin)).toBe(antes - (primera.leida ? 0 : 1));

      const sinLeer = await bandeja(admin, '?leida=false&limit=100');
      expect(sinLeer.data.every((n) => !n.leida)).toBe(true);
      const leidas = await bandeja(admin, '?leida=true&limit=100');
      expect(leidas.data.every((n) => n.leida)).toBe(true);

      const todas = await api().patch('/api/v1/notificaciones/leer-todas').set(conToken(admin));
      expect(todas.status).toBe(200);
      expect(await noLeidas(admin)).toBe(0);
    });

    it('nadie puede leer ni marcar notificaciones de otro usuario', async () => {
      const id = await nueva();
      await mover(admin, id, 'pesada_aprobada');
      await esperarHasta(async () => (await noLeidas(admin)) > 0);
      const ajena = (await bandeja(admin)).data[0]!;

      const r = await api()
        .patch(`/api/v1/notificaciones/${ajena.id}/leida`)
        .set(conToken(productor));
      expect(r.status).toBe(404);
      expect((await bandeja(productor)).data).toHaveLength(0);
    });

    it('valida parámetros y exige token', async () => {
      expect((await api().get('/api/v1/notificaciones')).status).toBe(401);
      expect((await api().get('/api/v1/notificaciones/unread-count')).status).toBe(401);
      const r = await api().get('/api/v1/notificaciones?limit=0').set(conToken(admin));
      expect(r.status).toBe(400);
      const l = await api().get('/api/v1/notificaciones?leida=quizas').set(conToken(admin));
      expect(l.status).toBe(400);
      const m = await api().patch('/api/v1/notificaciones/999999/leida').set(conToken(admin));
      expect(m.status).toBe(404);
    });

    it('el estado de la cola y la DLQ solo lo ve el administrador', async () => {
      expect((await api().get('/api/v1/notificaciones/cola').set(conToken(anden))).status).toBe(
        403,
      );
      const r = await api().get('/api/v1/notificaciones/cola').set(conToken(admin));
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({
        principal: { nombre: 'notificaciones' },
        muertas: { nombre: 'notificaciones-muertas' },
      });
    });
  });
});
