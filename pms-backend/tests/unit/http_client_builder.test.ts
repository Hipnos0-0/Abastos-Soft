// tests/unit/http_client_builder.test.ts
import http from 'http';
import { AddressInfo } from 'net';
import { expect } from 'chai';
import { HttpClientBuilder, HttpClientError } from '../../src/utils/http_client_builder';

interface RecordedRequest {
  method?: string;
  url?: string;
  headers: http.IncomingHttpHeaders;
  body: string;
}

type Handler = (req: http.IncomingMessage, res: http.ServerResponse, attempt: number) => void;

const startServer = async (handler: Handler) => {
  const requests: RecordedRequest[] = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => { body += chunk; });
    req.on('end', () => {
      requests.push({ method: req.method, url: req.url, headers: req.headers, body });
      handler(req, res, requests.length);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); })
  };
};

const rejection = async (action: () => Promise<unknown>): Promise<any> => {
  try {
    await action();
  } catch (error) {
    return error;
  }
  return undefined;
};

const json = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

describe('Pruebas unitarias: cliente HTTP (Builder)', () => {
  describe('validación al construir', () => {
    it('debe exigir una URL base', () => {
      expect(() => new HttpClientBuilder().build()).to.throw('sin una URL base válida');
    });

    it('debe rechazar URL mal formadas o con protocolos distintos de http y https', () => {
      expect(() => new HttpClientBuilder().setBaseUrl('no es una url').build()).to.throw('URL base inválida');
      expect(() => new HttpClientBuilder().setBaseUrl('ftp://servidor').build()).to.throw('http o https');
      expect(() => new HttpClientBuilder().setBaseUrl('file:///etc/passwd').build()).to.throw('http o https');
    });

    it('debe rechazar tiempos de espera y reintentos inválidos', () => {
      const base = () => new HttpClientBuilder().setBaseUrl('http://localhost');
      expect(() => base().setTimeout(0).build()).to.throw('mayor que 0');
      expect(() => base().setTimeout(-5).build()).to.throw('mayor que 0');
      expect(() => base().setRetries(-1).build()).to.throw('entre 0 y 5');
      expect(() => base().setRetries(6).build()).to.throw('entre 0 y 5');
      expect(() => base().setRetries(1.5).build()).to.throw('entre 0 y 5');
    });

    it('debe permitir encadenar los métodos de configuración', () => {
      const builder = new HttpClientBuilder();
      expect(builder.setBaseUrl('http://localhost').setTimeout(100).addHeader('X-A', '1').setBearerToken('t').setRetries(1)).to.equal(builder);
    });

    it('no debe afectar a un cliente ya construido cuando se modifica el builder', async () => {
      const server = await startServer((req, res) => json(res, 200, { ok: true }));
      try {
        const builder = new HttpClientBuilder().setBaseUrl(server.url).addHeader('X-Version', '1');
        const client = builder.build();
        builder.addHeader('X-Version', '2');
        await client.get('/x');

        expect(server.requests[0].headers['x-version']).to.equal('1');
      } finally {
        await server.close();
      }
    });
  });

  describe('peticiones', () => {
    it('debe hacer GET, enviar las cabeceras configuradas y devolver el JSON', async () => {
      const server = await startServer((req, res) => json(res, 200, { hola: 'mundo' }));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setBearerToken('abc').addHeader('X-Prueba', 'si').build();
        const data = await client.get<{ hola: string }>('/ruta?x=1');

        expect(data).to.deep.equal({ hola: 'mundo' });
        expect(server.requests[0]).to.deep.include({ method: 'GET', url: '/ruta?x=1' });
        expect(server.requests[0].headers.authorization).to.equal('Bearer abc');
        expect(server.requests[0].headers['x-prueba']).to.equal('si');
        expect(server.requests[0].headers['content-type']).to.equal(undefined);
      } finally {
        await server.close();
      }
    });

    it('debe enviar el cuerpo como JSON en un POST', async () => {
      const server = await startServer((req, res) => json(res, 201, { id: 1 }));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).build();
        await client.post('/crear', { nombre: 'Ñandú', n: 3 });

        expect(server.requests[0].method).to.equal('POST');
        expect(server.requests[0].headers['content-type']).to.equal('application/json');
        expect(JSON.parse(server.requests[0].body)).to.deep.equal({ nombre: 'Ñandú', n: 3 });
      } finally {
        await server.close();
      }
    });

    it('debe devolver texto cuando la respuesta no es JSON y undefined cuando está vacía', async () => {
      const server = await startServer((req, res, attempt) => {
        if (attempt === 1) {
          res.writeHead(200, { 'Content-Type': 'text/plain' });
          res.end('texto plano');
        } else {
          res.writeHead(204);
          res.end();
        }
      });
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).build();
        expect(await client.get('/a')).to.equal('texto plano');
        expect(await client.get('/b')).to.equal(undefined);
      } finally {
        await server.close();
      }
    });

    it('debe exigir que la ruta empiece con "/" para no salirse de la URL base', async () => {
      const client = new HttpClientBuilder().setBaseUrl('http://127.0.0.1:1').build();
      const error = await rejection(() => client.get('http://otro-sitio.com/x'));
      expect(error).to.be.instanceOf(HttpClientError);
      expect(error.message).to.include('debe empezar con "/"');
    });
  });

  describe('errores', () => {
    it('debe lanzar HttpClientError con el código de estado y no reintentar un 404', async () => {
      const server = await startServer((req, res) => json(res, 404, { error: 'no existe' }));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(3, 1).build();
        const error = await rejection(() => client.get('/falta'));

        expect(error).to.be.instanceOf(HttpClientError);
        expect(error.status).to.equal(404);
        expect(server.requests).to.have.lengthOf(1);
      } finally {
        await server.close();
      }
    });

    it('debe lanzar HttpClientError sin estado cuando no hay conexión', async () => {
      const server = await startServer((req, res) => json(res, 200, {}));
      const url = server.url;
      await server.close();

      const client = new HttpClientBuilder().setBaseUrl(url).setTimeout(500).build();
      const error = await rejection(() => client.get('/x'));
      expect(error).to.be.instanceOf(HttpClientError);
      expect(error.status).to.equal(undefined);
      expect(error.message).to.match(/^Error de red/);
    });

    it('debe cancelar la petición cuando se agota el tiempo de espera', async () => {
      const server = await startServer(() => undefined);
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setTimeout(60).build();
        const started = Date.now();
        const error = await rejection(() => client.get('/lento'));

        expect(error).to.be.instanceOf(HttpClientError);
        expect(error.message).to.equal('Tiempo de espera agotado (60 ms)');
        expect(Date.now() - started).to.be.lessThan(1500);
      } finally {
        await server.close();
      }
    });
  });

  describe('reintentos', () => {
    const flaky = (failures: number, status: number): Handler => (req, res, attempt) =>
      attempt <= failures ? json(res, status, { error: 'temporal' }) : json(res, 200, { ok: true, attempt });

    it('debe reintentar un GET que falla con 503 hasta que funcione', async () => {
      const server = await startServer(flaky(2, 503));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(3, 1).build();
        expect(await client.get('/x')).to.deep.equal({ ok: true, attempt: 3 });
        expect(server.requests).to.have.lengthOf(3);
      } finally {
        await server.close();
      }
    });

    it('debe reintentar también ante un 429', async () => {
      const server = await startServer(flaky(1, 429));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(2, 1).build();
        await client.get('/x');
        expect(server.requests).to.have.lengthOf(2);
      } finally {
        await server.close();
      }
    });

    it('debe rendirse tras agotar los reintentos y lanzar el último error', async () => {
      const server = await startServer(flaky(99, 502));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(2, 1).build();
        const error = await rejection(() => client.get('/x'));

        expect(error.status).to.equal(502);
        expect(server.requests).to.have.lengthOf(3);
      } finally {
        await server.close();
      }
    });

    it('no debe reintentar un POST por defecto para no duplicar la operación', async () => {
      const server = await startServer(flaky(1, 503));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(3, 1).build();
        const error = await rejection(() => client.post('/x', { a: 1 }));

        expect(error.status).to.equal(503);
        expect(server.requests).to.have.lengthOf(1);
      } finally {
        await server.close();
      }
    });

    it('debe reintentar un POST solo cuando se pide explícitamente', async () => {
      const server = await startServer(flaky(1, 503));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(3, 1).build();
        await client.post('/x', { a: 1 }, { retry: true });
        expect(server.requests).to.have.lengthOf(2);
      } finally {
        await server.close();
      }
    });

    it('debe esperar de forma exponencial entre reintentos', async () => {
      const server = await startServer(flaky(2, 503));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).setRetries(3, 40).build();
        const started = Date.now();
        await client.get('/x');
        expect(Date.now() - started).to.be.at.least(110);
      } finally {
        await server.close();
      }
    });

    it('no debe reintentar cuando los reintentos están en 0', async () => {
      const server = await startServer(flaky(1, 503));
      try {
        const client = new HttpClientBuilder().setBaseUrl(server.url).build();
        await rejection(() => client.get('/x'));
        expect(server.requests).to.have.lengthOf(1);
      } finally {
        await server.close();
      }
    });
  });
});
