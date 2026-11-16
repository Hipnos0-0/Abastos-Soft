import { randomUUID } from 'node:crypto';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';
import { crearProducto, crearProductor, rfcUnico } from '../helpers/fixtures';

interface Pagina {
  data: Array<{ id: number; nombre?: string }>;
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

describe('Contratos HTTP de la API', () => {
  let admin: string;
  let cajero: string;
  let productorToken: string;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    cajero = await tokenDeRol('cajero_bascula');
    productorToken = await tokenDeRol('productor');
  });

  afterAll(detenerServidor);

  describe('salud y autenticación', () => {
    it('GET /api/v1/health responde 200', async () => {
      const r = await api().get('/api/v1/health');
      expect(r.status).toBe(200);
    });

    it('registra un usuario como productor (201) y rechaza el correo repetido (409)', async () => {
      const email = `${randomUUID()}@pruebas.test`;
      const datos = { nombre: 'Ana Pérez', email, password: 'Contrasena123' };
      const alta = await api().post('/api/v1/auth/register').send(datos);
      expect(alta.status).toBe(201);
      expect(JSON.stringify(alta.body)).not.toContain('password');
      expect((await api().post('/api/v1/auth/register').send(datos)).status).toBe(409);
    });

    it('rechaza un registro inválido con 400', async () => {
      const r = await api().post('/api/v1/auth/register').send({ email: 'no-es-correo' });
      expect(r.status).toBe(400);
    });

    it('inicia sesión (200), consulta el perfil y renueva el token', async () => {
      const email = `${randomUUID()}@pruebas.test`;
      await api().post('/api/v1/auth/register').send({
        nombre: 'Luis Gómez',
        email,
        password: 'Contrasena123',
      });
      const login = await api()
        .post('/api/v1/auth/login')
        .send({ email, password: 'Contrasena123' });
      expect(login.status).toBe(200);
      const sesion = login.body as { accessToken: string; refreshToken: string };

      const perfil = await api().get('/api/v1/auth/me').set(conToken(sesion.accessToken));
      expect(perfil.status).toBe(200);
      expect(perfil.body).toMatchObject({ usuario: { email } });

      const renovada = await api()
        .post('/api/v1/auth/refresh-token')
        .send({ refreshToken: sesion.refreshToken });
      expect(renovada.status).toBe(200);
    });

    it('responde 401 con credenciales incorrectas o token inválido', async () => {
      const login = await api()
        .post('/api/v1/auth/login')
        .send({ email: 'nadie@pruebas.test', password: 'incorrecta' });
      expect(login.status).toBe(401);
      expect((await api().get('/api/v1/auth/me')).status).toBe(401);
      expect((await api().get('/api/v1/auth/me').set(conToken('token.falso.xyz'))).status).toBe(
        401,
      );
      expect(
        (await api().post('/api/v1/auth/refresh-token').send({ refreshToken: 'falso' })).status,
      ).toBe(401);
    });
  });

  describe('control de acceso por rol (RBAC)', () => {
    it('GET /productores sin token responde 401', async () => {
      expect((await api().get('/api/v1/productores')).status).toBe(401);
    });

    it('el productor no puede consultar productores (403) ni el cajero crearlos (403)', async () => {
      expect((await api().get('/api/v1/productores').set(conToken(productorToken))).status).toBe(
        403,
      );
      const r = await api()
        .post('/api/v1/productores')
        .set(conToken(cajero))
        .send({ nombre: 'Intruso', rfc: rfcUnico() });
      expect(r.status).toBe(403);
    });

    it('solo el administrador puede eliminar', async () => {
      const id = await crearProductor(admin);
      expect((await api().delete(`/api/v1/productores/${id}`).set(conToken(cajero))).status).toBe(
        403,
      );
    });
  });

  describe('CRUD de productores', () => {
    it('crea (201), consulta (200), actualiza (200) y elimina (204)', async () => {
      const rfc = rfcUnico();
      const alta = await api()
        .post('/api/v1/productores')
        .set(conToken(admin))
        .send({ nombre: 'Juan Pérez', rfc: rfc.toLowerCase(), telefono: '6671234567' });
      expect(alta.status).toBe(201);
      const { id } = alta.body as { id: number };
      expect(alta.body).toMatchObject({ rfc });

      expect((await api().get(`/api/v1/productores/${id}`).set(conToken(admin))).status).toBe(200);

      const cambio = await api()
        .patch(`/api/v1/productores/${id}`)
        .set(conToken(admin))
        .send({ nombre: 'Juan Pérez Ortega' });
      expect(cambio.status).toBe(200);
      expect(cambio.body).toMatchObject({ nombre: 'Juan Pérez Ortega' });

      expect((await api().delete(`/api/v1/productores/${id}`).set(conToken(admin))).status).toBe(
        204,
      );
      expect((await api().get(`/api/v1/productores/${id}`).set(conToken(admin))).status).toBe(404);
    });

    it('responde 409 con un RFC repetido y 400 con datos inválidos', async () => {
      const rfc = rfcUnico();
      const datos = { nombre: 'Productor Repetido', rfc };
      expect(
        (await api().post('/api/v1/productores').set(conToken(admin)).send(datos)).status,
      ).toBe(201);
      expect(
        (await api().post('/api/v1/productores').set(conToken(admin)).send(datos)).status,
      ).toBe(409);
      const invalido = await api()
        .post('/api/v1/productores')
        .set(conToken(admin))
        .send({ nombre: 'X', rfc: 'RFC-INVALIDO' });
      expect(invalido.status).toBe(400);
    });

    it('responde 404 con un id inexistente y 400 con un cuerpo sin campos', async () => {
      expect((await api().get('/api/v1/productores/999999').set(conToken(admin))).status).toBe(404);
      const id = await crearProductor(admin);
      const vacio = await api().patch(`/api/v1/productores/${id}`).set(conToken(admin)).send({});
      expect(vacio.status).toBe(400);
    });

    it('responde 422 al referenciar un registro que no existe', async () => {
      const r = await api()
        .post('/api/v1/entradaconsignaciones')
        .set(conToken(admin))
        .send({ productorId: 999999 });
      expect(r.status).toBe(422);
    });
  });

  describe('búsqueda, filtros y paginación (e2.1)', () => {
    const etiqueta = `Filtro${Date.now()}`;

    beforeAll(async () => {
      for (const sufijo of ['Alfa', 'Beta', 'Gamma']) {
        await api()
          .post('/api/v1/productores')
          .set(conToken(admin))
          .send({ nombre: `${etiqueta} ${sufijo}`, rfc: rfcUnico() });
      }
    });

    it('filtra por nombre de forma parcial y sin distinguir mayúsculas', async () => {
      const r = await api()
        .get(`/api/v1/productores?nombre=${etiqueta.toLowerCase()}`)
        .set(conToken(admin));
      expect(r.status).toBe(200);
      expect((r.body as Pagina).total).toBe(3);
    });

    it('filtra por RFC exacto aunque se escriba en minúsculas', async () => {
      const rfc = rfcUnico();
      await api().post('/api/v1/productores').set(conToken(admin)).send({ nombre: 'Con RFC', rfc });
      const r = await api()
        .get(`/api/v1/productores?rfc=${rfc.toLowerCase()}`)
        .set(conToken(admin));
      expect((r.body as Pagina).total).toBe(1);
    });

    it('pagina con page, limit, total y totalPages', async () => {
      const r = await api()
        .get(`/api/v1/productores?nombre=${etiqueta}&page=2&limit=2`)
        .set(conToken(admin));
      const cuerpo = r.body as Pagina;
      expect(cuerpo).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
      expect(cuerpo.data).toHaveLength(1);
    });

    it('ordena de forma ascendente y descendente', async () => {
      const asc = await api()
        .get(`/api/v1/productores?nombre=${etiqueta}&sortBy=nombre&order=ASC`)
        .set(conToken(admin));
      const desc = await api()
        .get(`/api/v1/productores?nombre=${etiqueta}&sortBy=nombre&order=desc`)
        .set(conToken(admin));
      const nombresAsc = (asc.body as Pagina).data.map((p) => p.nombre);
      const nombresDesc = (desc.body as Pagina).data.map((p) => p.nombre);
      expect(nombresAsc).toEqual([...nombresAsc].sort());
      expect(nombresDesc).toEqual([...nombresAsc].reverse());
    });

    it.each([
      ['sortBy fuera de la lista', 'productores?sortBy=password'],
      ['order inválido', 'productores?order=sideways'],
      ['limit demasiado grande', 'productores?limit=500'],
      ['page en cero', 'productores?page=0'],
      ['filtro numérico inválido', 'lotes?producto=abc'],
    ])('responde 400 con %s', async (_caso, ruta) => {
      expect((await api().get(`/api/v1/${ruta}`).set(conToken(admin))).status).toBe(400);
    });

    it('/lotes es un alias de /tarimalotes y filtra por producto y frescura', async () => {
      const productoId = await crearProducto(admin);
      const r = await api()
        .get(`/api/v1/lotes?producto=${productoId}&frescura=3`)
        .set(conToken(admin));
      expect(r.status).toBe(200);
      expect(r.body).toMatchObject({ total: 0, totalPages: 1, page: 1, limit: 10 });
    });

    it('sirve la misma lista desde caché sin cambiar el resultado', async () => {
      const ruta = `/api/v1/productores?nombre=${etiqueta}`;
      const primera = await api().get(ruta).set(conToken(admin));
      const segunda = await api().get(ruta).set(conToken(admin));
      expect(segunda.body).toEqual(primera.body);
    });
  });
});
