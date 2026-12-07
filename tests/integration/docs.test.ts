import SwaggerParser from '@apidevtools/swagger-parser';
import { api, detenerServidor, iniciarServidor } from '../helpers/app';
import { conToken, tokenDeRol } from '../helpers/usuarios';

interface Operacion {
  tags?: string[];
  summary?: string;
  security?: unknown[];
  requestBody?: { content: { 'application/json': { schema: { required?: string[] } } } };
  responses: Record<string, unknown>;
}
interface Especificacion {
  openapi: string;
  info: { title: string; version: string };
  paths: Record<string, Record<string, Operacion>>;
  components: {
    securitySchemes: Record<string, { type: string; scheme: string; bearerFormat: string }>;
    schemas: Record<string, unknown>;
    responses: Record<string, unknown>;
  };
}

const METODOS = ['get', 'post', 'patch', 'delete'] as const;
/** Una ruta con id que nunca existe, para no tocar datos al recorrer la especificación. */
const ID_INEXISTENTE = '2147483647';

describe('Documentación OpenAPI / Swagger (e4.2)', () => {
  let spec: Especificacion;
  let admin: string;

  beforeAll(async () => {
    await iniciarServidor();
    admin = await tokenDeRol('administrador_bodega');
    spec = (await api().get('/api/docs-json')).body as Especificacion;
  });

  afterAll(detenerServidor);

  describe('Swagger UI en /api/docs', () => {
    it('responde 200 con la página HTML, sin autenticación', async () => {
      const r = await api().get('/api/docs');
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('text/html');
      expect(r.text).toContain('swagger-ui');
      expect(r.text).toContain('/api/docs-json');
    });

    it('acepta la barra final y la petición HEAD', async () => {
      expect((await api().get('/api/docs/')).status).toBe(200);
      const head = await api().head('/api/docs');
      expect(head.status).toBe(200);
      expect(head.text ?? '').toBe('');
    });

    it('sirve los archivos de Swagger UI desde el propio servidor', async () => {
      const js = await api().get('/api/docs/swagger-ui-bundle.js');
      expect(js.status).toBe(200);
      expect(js.headers['content-type']).toContain('javascript');
      const css = await api().get('/api/docs/swagger-ui.css');
      expect(css.status).toBe(200);
      expect(css.headers['content-type']).toContain('text/css');
    });

    it('no expone otros archivos ni sale de la carpeta (404)', async () => {
      expect((await api().get('/api/docs/package.json')).status).toBe(404);
      expect((await api().get('/api/docs/..%2f..%2fpackage.json')).status).toBe(404);
      expect((await api().get('/api/docs/swagger-ui-bundle.js.map')).status).toBe(404);
    });

    it('rechaza escrituras con 405 y la cabecera Allow', async () => {
      const r = await api().post('/api/docs').send({});
      expect(r.status).toBe(405);
      expect(r.headers.allow).toContain('GET');
      expect((await api().delete('/api/docs-json')).status).toBe(405);
    });
  });

  describe('especificación en /api/docs-json', () => {
    it('responde 200 JSON, sin autenticación', async () => {
      const r = await api().get('/api/docs-json');
      expect(r.status).toBe(200);
      expect(r.headers['content-type']).toContain('application/json');
    });

    it('es un documento OpenAPI 3.0 con los datos del proyecto', () => {
      expect(spec.openapi).toMatch(/^3\.0\./);
      expect(spec.info.title).toContain('Abastos Soft');
      expect(spec.info.version).toBeTruthy();
    });

    it('es válido y todas sus referencias ($ref) se resuelven', async () => {
      const validado = await SwaggerParser.validate(JSON.parse(JSON.stringify(spec)));
      expect(Object.keys(validado.paths ?? {}).length).toBeGreaterThan(30);
    });

    it('declara el esquema BearerAuth (JWT)', () => {
      expect(spec.components.securitySchemes.BearerAuth).toMatchObject({
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      });
    });

    it('documenta autenticación, recursos, operaciones, estados, trazabilidad y reportes', () => {
      const esperadas = [
        '/api/v1/health',
        '/api/v1/auth/register',
        '/api/v1/auth/login',
        '/api/v1/auth/refresh-token',
        '/api/v1/auth/logout',
        '/api/v1/metricas',
        '/api/v1/auth/me',
        '/api/v1/productos',
        '/api/v1/productores',
        '/api/v1/productores/{id}',
        '/api/v1/productoagricolas',
        '/api/v1/entradaconsignaciones',
        '/api/v1/entradaconsignaciones/{id}/estado',
        '/api/v1/entradaconsignaciones/{id}/en_anden',
        '/api/v1/tarimalotes',
        '/api/v1/ventamayoreos',
        '/api/v1/liquidacionproductores',
        '/api/v1/entradas',
        '/api/v1/ventas-mayoreo',
        '/api/v1/liquidaciones',
        '/api/v1/notificaciones',
        '/api/v1/notificaciones/unread-count',
        '/api/v1/notificaciones/{id}/leida',
        '/api/v1/audit-logs',
        '/api/v1/eventos',
        '/api/v1/proyecciones/entradas',
        '/api/v1/reportes/analitica',
        '/api/v1/reportes/balance',
        '/api/v1/reportes/balance-bodega',
        '/api/v1/reportes/exportar/excel',
        '/api/v1/reportes/exportar/pdf',
      ];
      for (const ruta of esperadas) expect(spec.paths).toHaveProperty([ruta]);
    });

    it('cada operación tiene etiqueta, resumen y al menos una respuesta', () => {
      for (const [ruta, metodos] of Object.entries(spec.paths)) {
        for (const metodo of METODOS) {
          const op = metodos[metodo];
          if (!op) continue;
          const nombre = `${metodo.toUpperCase()} ${ruta}`;
          expect({ nombre, etiquetas: op.tags?.length ?? 0 }).toEqual({ nombre, etiquetas: 1 });
          expect({ nombre, resumen: Boolean(op.summary) }).toEqual({ nombre, resumen: true });
          expect(Object.keys(op.responses).length).toBeGreaterThan(0);
        }
      }
    });

    it('los cuerpos se generan de los mismos esquemas Zod que validan la API', () => {
      const login = spec.paths['/api/v1/auth/login']!.post!;
      expect(login.requestBody!.content['application/json'].schema.required).toEqual(
        expect.arrayContaining(['email', 'password']),
      );
      const venta = spec.paths['/api/v1/ventas-mayoreo']!.post!;
      expect(venta.requestBody!.content['application/json'].schema.required).toEqual(
        expect.arrayContaining(['tarimaLoteId', 'cantidadCajas', 'tipoPago']),
      );
      const entrada = spec.paths['/api/v1/entradas']!.post!;
      expect(entrada.requestBody!.content['application/json'].schema.required).toEqual(
        expect.arrayContaining(['productorId', 'lotes']),
      );
    });

    it('la documentación no filtra secretos ni datos de entorno', () => {
      const texto = JSON.stringify(spec).toLowerCase();
      expect(texto).not.toContain(process.env.JWT_SECRET?.toLowerCase() ?? '__sin_secreto__');
      expect(texto).not.toContain('postgres://');
    });
  });

  describe('la especificación coincide con el comportamiento real', () => {
    const publicas = new Set([
      'GET /api/v1/health',
      'POST /api/v1/auth/register',
      'POST /api/v1/auth/login',
      'POST /api/v1/auth/refresh-token',
      'GET /api/v1/productos',
    ]);

    function concreta(ruta: string): string {
      return ruta.replace('{id}', ID_INEXISTENTE);
    }

    function operaciones(): Array<{
      metodo: (typeof METODOS)[number];
      ruta: string;
      op: Operacion;
    }> {
      const lista: Array<{ metodo: (typeof METODOS)[number]; ruta: string; op: Operacion }> = [];
      for (const [ruta, metodos] of Object.entries(spec.paths)) {
        for (const metodo of METODOS) {
          const op = metodos[metodo];
          if (op) lista.push({ metodo, ruta, op });
        }
      }
      return lista;
    }

    it('toda operación protegida exige token (401) y toda pública no lo exige', async () => {
      for (const { metodo, ruta, op } of operaciones()) {
        const clave = `${metodo.toUpperCase()} ${ruta}`;
        const r = await api()[metodo](concreta(ruta)).send({});
        const protegida = Array.isArray(op.security) && op.security.length > 0;
        expect({ clave, protegida }).toEqual({ clave, protegida: !publicas.has(clave) });
        if (protegida) expect({ clave, status: r.status }).toEqual({ clave, status: 401 });
        else expect({ clave, status: r.status }).not.toEqual({ clave, status: 401 });
      }
    });

    it('toda ruta documentada existe en la API (nunca cae en "Ruta no encontrada")', async () => {
      for (const { metodo, ruta } of operaciones()) {
        if (ruta.includes('/exportar/') || ruta.endsWith('/logout')) continue; // generan archivos; se prueban en reportes.test
        const clave = `${metodo.toUpperCase()} ${ruta}`;
        const r = await api()
          [metodo](concreta(ruta))
          .set(conToken(admin))
          .send(metodo === 'get' || metodo === 'delete' ? undefined : {});
        const mensaje = (r.body as { error?: string }).error;
        expect({ clave, mensaje }).not.toEqual({ clave, mensaje: 'Ruta no encontrada' });
        expect({ clave, status: r.status }).not.toEqual({ clave, status: 405 });
      }
    });

    it('un flujo real descrito en la documentación funciona de punta a punta', async () => {
      // registrar → iniciar sesión → perfil, tal como lo explica la descripción de la API
      const email = `docs-${Date.now()}@pruebas.test`;
      const alta = await api()
        .post('/api/v1/auth/register')
        .send({ nombre: 'Lectora Docs', email, password: 'Contrasena123' });
      expect(alta.status).toBe(201);
      const sesion = await api()
        .post('/api/v1/auth/login')
        .send({ email, password: 'Contrasena123' });
      expect(sesion.status).toBe(200);
      const cuerpo = sesion.body as { tokenType: string; accessToken: string };
      expect(cuerpo.tokenType).toBe('Bearer');
      const perfil = await api().get('/api/v1/auth/me').set(conToken(cuerpo.accessToken));
      expect(perfil.status).toBe(200);
      expect((perfil.body as { usuario: { email: string } }).usuario.email).toBe(email);
    });
  });
});
