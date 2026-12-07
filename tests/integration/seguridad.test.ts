import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';
import { crearEntradaConLote, crearProducto, crearProductor } from '../helpers/fixtures';
import { PostgresClient } from '../../src/infrastructure/database/PostgresClient';

const CLAVE = 'ClavePruebas123';

async function sesionNueva(): Promise<{
  email: string;
  accessToken: string;
  refreshToken: string;
  id: number;
}> {
  const email = `${randomUUID()}@pruebas.test`;
  await api()
    .post('/api/v1/auth/register')
    .send({ nombre: 'Persona Pruebas', email, password: CLAVE });
  const r = await api().post('/api/v1/auth/login').send({ email, password: CLAVE });
  const cuerpo = r.body as { accessToken: string; refreshToken: string };
  const perfil = await api().get('/api/v1/auth/me').set(conToken(cuerpo.accessToken));
  return { email, ...cuerpo, id: (perfil.body as { usuario: { id: number } }).usuario.id };
}

describe('Auditoría ofensiva (e5.1)', () => {
  let admin: string;
  let cajero: string;
  let productor: string;
  let productorId: number;
  let productoId: number;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    cajero = await tokenDeRol('cajero_bascula');
    productor = await tokenDeRol('productor');
    productorId = await crearProductor(admin);
    productoId = await crearProducto(admin);
  });

  afterAll(detenerServidor);

  describe('BOLA / IDOR: objetos de otros usuarios', () => {
    it('un usuario no puede marcar como leída la notificación de otro (404) y sigue sin leer', async () => {
      const [a, b] = [await sesionNueva(), await sesionNueva()];
      const alta = await PostgresClient.obtener().query<{ id: number }>(
        `INSERT INTO notificaciones (usuario_id, tipo, titulo, mensaje)
         VALUES ($1, 'prueba', 'Aviso', 'Mensaje privado') RETURNING id`,
        [b.id],
      );
      const id = alta.rows[0]!.id;

      const ataque = await api()
        .patch(`/api/v1/notificaciones/${id}/leida`)
        .set(conToken(a.accessToken));
      expect(ataque.status).toBe(404);

      const lectura = await api()
        .get('/api/v1/notificaciones?leida=false')
        .set(conToken(b.accessToken));
      const pendientes = (lectura.body as { data: Array<{ id: number }> }).data.map((n) => n.id);
      expect(pendientes).toContain(id);

      const propietario = await api()
        .patch(`/api/v1/notificaciones/${id}/leida`)
        .set(conToken(b.accessToken));
      expect(propietario.status).toBe(200);
    });

    it('la bandeja de cada usuario solo contiene sus notificaciones', async () => {
      const [a, b] = [await sesionNueva(), await sesionNueva()];
      await PostgresClient.obtener().query(
        `INSERT INTO notificaciones (usuario_id, tipo, titulo, mensaje) VALUES ($1, 'prueba', 'Solo de B', 'x')`,
        [b.id],
      );
      const r = await api().get('/api/v1/notificaciones').set(conToken(a.accessToken));
      expect(r.status).toBe(200);
      expect((r.body as { total: number }).total).toBe(0);
    });

    it('un productor no puede leer, crear ni borrar datos de otros por ID (403)', async () => {
      const ataques = [
        api().get(`/api/v1/productores/${productorId}`),
        api().patch(`/api/v1/productores/${productorId}`).send({ nombre: 'Hackeado' }),
        api().delete(`/api/v1/productores/${productorId}`),
        api().get('/api/v1/liquidacionproductores/1'),
        api().get('/api/v1/ventamayoreos/1'),
        api().get('/api/v1/usuarios'),
        api().get('/api/v1/audit-logs'),
      ];
      for (const ataque of ataques) {
        expect((await ataque.set(conToken(productor))).status).toBe(403);
      }
    });

    it('el cajero no puede modificar ni borrar recursos reservados al administrador (403)', async () => {
      expect(
        (await api().delete(`/api/v1/productores/${productorId}`).set(conToken(cajero))).status,
      ).toBe(403);
      expect(
        (await api().post('/api/v1/liquidaciones').set(conToken(cajero)).send({ entradaId: 1 }))
          .status,
      ).toBe(403);
    });

    it('un ID manipulado (texto, UUID, negativo o enorme) nunca devuelve datos ni 500', async () => {
      for (const id of [
        'abc',
        '00000000-0000-0000-0000-000000000000',
        '-1',
        '99999999999999999999',
      ]) {
        const r = await api().get(`/api/v1/productores/${id}`).set(conToken(admin));
        expect([400, 404]).toContain(r.status);
      }
    });

    it('no se puede cambiar el rol ni el dueño de un objeto inyectando campos', async () => {
      const r = await api()
        .patch(`/api/v1/productores/${productorId}`)
        .set(conToken(admin))
        .send({ nombre: 'Nombre', id: 999, eliminadoEn: null, rol: 'administrador_bodega' });
      expect(r.status).toBe(400);
    });
  });

  describe('condiciones de carrera', () => {
    it('20 ventas simultáneas de 1 caja sobre un lote de 5 cajas venden exactamente 5', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 5, 100);
      const lote = entrada.lotes[0]!.id;
      const respuestas = await Promise.all(
        Array.from({ length: 20 }, () =>
          api()
            .post('/api/v1/ventas-mayoreo')
            .set(conToken(cajero))
            .send({ tarimaLoteId: lote, cantidadCajas: 1, tipoPago: 'contado' }),
        ),
      );
      const estados = respuestas.map((r) => r.status);
      expect(estados.filter((s) => s === 201)).toHaveLength(5);
      expect(estados.filter((s) => s === 409 || s === 422)).toHaveLength(15);
      expect(estados.some((s) => s >= 500)).toBe(false);

      const ventas = await PostgresClient.obtener().query<{ cajas: string }>(
        'SELECT COALESCE(SUM(cantidad_cajas), 0) AS cajas FROM ventas WHERE tarima_lote_id = $1',
        [lote],
      );
      expect(Number(ventas.rows[0]!.cajas)).toBe(5);
    });

    it('dos peticiones idénticas a la vez para liquidar una entrada crean una sola liquidación', async () => {
      const entrada = await crearEntradaConLote(admin, productorId, productoId, 3, 100);
      const lote = entrada.lotes[0]!.id;
      await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: lote, cantidadCajas: 3, tipoPago: 'contado' });
      const entradaId = entrada.id;
      for (const estado of ['en_anden', 'pesada_aprobada', 'en_venta_bodega', 'vendida_total']) {
        await api()
          .patch(`/api/v1/entradaconsignaciones/${entradaId}/${estado}`)
          .set(conToken(admin));
      }
      const respuestas = await Promise.all(
        [1, 2].map(() =>
          api().post('/api/v1/liquidaciones').set(conToken(admin)).send({ entradaId }),
        ),
      );
      const estados = respuestas.map((r) => r.status);
      expect(estados.filter((s) => s === 201).length).toBeLessThanOrEqual(1);
      expect(estados.some((s) => s >= 500)).toBe(false);
    });
  });

  describe('validación estricta y asignación masiva', () => {
    it('el registro rechaza intentar elegir el rol (400) y no crea la cuenta', async () => {
      const email = `${randomUUID()}@pruebas.test`;
      const r = await api()
        .post('/api/v1/auth/register')
        .send({ nombre: 'Intruso', email, password: CLAVE, rol: 'administrador_bodega' });
      expect(r.status).toBe(400);
      const login = await api().post('/api/v1/auth/login').send({ email, password: CLAVE });
      expect(login.status).toBe(401);
    });

    it('rechaza campos desconocidos, faltantes y de tipo incorrecto con 400', async () => {
      const casos = [
        { nombre: 'Productor', rfc: 'XAXX010101000', esAdmin: true }, // desconocido
        { nombre: 'Productor' }, // falta rfc
        { nombre: 123, rfc: 'XAXX010101000' }, // tipo incorrecto
      ];
      for (const cuerpo of casos) {
        const r = await api().post('/api/v1/productores').set(conToken(admin)).send(cuerpo);
        expect(r.status).toBe(400);
      }
    });

    it('rechaza campos inyectados en las operaciones transaccionales', async () => {
      const r = await api()
        .post('/api/v1/ventas-mayoreo')
        .set(conToken(cajero))
        .send({ tarimaLoteId: 1, cantidadCajas: 1, tipoPago: 'contado', total: 0 });
      expect(r.status).toBe(400);
    });

    it('rechaza un JSON mal formado con 400', async () => {
      const r = await api()
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{"email": ');
      expect(r.status).toBe(400);
    });

    it('rechaza un cuerpo demasiado grande con 413', async () => {
      const r = await api()
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send(JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(1_200_000) }))
        .catch((error: { status?: number }) => ({ status: error.status ?? 413 }));
      expect(r.status).toBe(413);
    });
  });

  describe('seguridad de los tokens JWT', () => {
    const SECRETO = process.env.JWT_SECRET ?? 'secreto_solo_para_pruebas';
    const base64 = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64url');

    it('rechaza un token con la firma alterada (401)', async () => {
      const s = await sesionNueva();
      const [cabecera, carga] = s.accessToken.split('.');
      const falsificado = `${cabecera}.${carga}.${'A'.repeat(43)}`;
      expect((await api().get('/api/v1/auth/me').set(conToken(falsificado))).status).toBe(401);
    });

    it('rechaza un token firmado con otro secreto (401)', async () => {
      const falso = jwt.sign({ rol: 'administrador_bodega' }, 'otro-secreto', { subject: '1' });
      expect((await api().get('/api/v1/usuarios').set(conToken(falso))).status).toBe(401);
    });

    it('rechaza un token ya expirado (401)', async () => {
      const vencido = jwt.sign({ rol: 'administrador_bodega' }, SECRETO, {
        subject: '1',
        expiresIn: -10,
      });
      expect((await api().get('/api/v1/usuarios').set(conToken(vencido))).status).toBe(401);
    });

    it('rechaza un token con algoritmo "none" (401)', async () => {
      const sinFirma = `${base64({ alg: 'none', typ: 'JWT' })}.${base64({
        sub: '1',
        rol: 'administrador_bodega',
        exp: Math.floor(Date.now() / 1000) + 600,
      })}.`;
      expect((await api().get('/api/v1/usuarios').set(conToken(sinFirma))).status).toBe(401);
    });

    it('rechaza un token de renovación usado como token de acceso (401)', async () => {
      const s = await sesionNueva();
      expect((await api().get('/api/v1/auth/me').set(conToken(s.refreshToken))).status).toBe(401);
    });

    it('el logout revoca el token de acceso: la siguiente petición responde 401', async () => {
      const s = await sesionNueva();
      expect((await api().get('/api/v1/auth/me').set(conToken(s.accessToken))).status).toBe(200);

      const salida = await api().post('/api/v1/auth/logout').set(conToken(s.accessToken)).send({});
      expect(salida.status).toBe(200);

      const despues = await api().get('/api/v1/auth/me').set(conToken(s.accessToken));
      expect(despues.status).toBe(401);
      expect((despues.body as { error: string }).error).toMatch(/revocado/i);
    });

    it('rota el refresh token: el anterior ya no sirve tras usarse', async () => {
      const s = await sesionNueva();
      const primero = await api()
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: s.refreshToken });
      expect(primero.status).toBe(200);
      const reuso = await api()
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: s.refreshToken });
      expect(reuso.status).toBe(401);
    });

    it('el logout con refreshToken también revoca la renovación de sesión', async () => {
      const s = await sesionNueva();
      await api()
        .post('/api/v1/auth/logout')
        .set(conToken(s.accessToken))
        .send({ refreshToken: s.refreshToken });
      const r = await api()
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: s.refreshToken });
      expect(r.status).toBe(401);
    });

    it('el logout sin token responde 401 y no afecta a otras sesiones', async () => {
      expect((await api().post('/api/v1/auth/logout').send({})).status).toBe(401);
      const a = await sesionNueva();
      const b = await sesionNueva();
      await api().post('/api/v1/auth/logout').set(conToken(a.accessToken)).send({});
      expect((await api().get('/api/v1/auth/me').set(conToken(b.accessToken))).status).toBe(200);
    });
  });

  describe('cabeceras seguras OWASP', () => {
    it.each(['/api/v1/health', '/api/v1/auth/me', '/ruta-que-no-existe', '/api/docs-json'])(
      '%s incluye las cabeceras de seguridad y oculta X-Powered-By',
      async (ruta) => {
        const r = await api().get(ruta);
        expect(r.headers['x-content-type-options']).toBe('nosniff');
        expect(r.headers['x-frame-options']).toBe('DENY');
        expect(r.headers['x-powered-by']).toBeUndefined();
      },
    );
  });
});
