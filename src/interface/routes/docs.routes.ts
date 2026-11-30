import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { construirEspecificacion } from '../openapi/especificacion';

/** Archivos de Swagger UI que se sirven desde el propio servidor (sin depender de una CDN). */
const ACTIVOS: Record<string, string> = {
  'swagger-ui.css': 'text/css; charset=utf-8',
  'swagger-ui-bundle.js': 'application/javascript; charset=utf-8',
  'swagger-ui-standalone-preset.js': 'application/javascript; charset=utf-8',
  'favicon-32x32.png': 'image/png',
  'favicon-16x16.png': 'image/png',
};

const PAGINA = `<!DOCTYPE html>
<html lang="es">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Abastos Soft - Documentación de la API</title>
    <link rel="icon" type="image/png" href="/api/docs/favicon-32x32.png" />
    <link rel="stylesheet" href="/api/docs/swagger-ui.css" />
  </head>
  <body>
    <div id="swagger-ui"></div>
    <script src="/api/docs/swagger-ui-bundle.js"></script>
    <script src="/api/docs/swagger-ui-standalone-preset.js"></script>
    <script>
      window.onload = function () {
        window.ui = SwaggerUIBundle({
          url: '/api/docs-json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          persistAuthorization: true,
          presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
          layout: 'StandaloneLayout',
        });
      };
    </script>
  </body>
</html>
`;

let especificacion: string | undefined;
const cacheActivos = new Map<string, Buffer>();

function carpetaSwaggerUi(): string {
  return dirname(require.resolve('swagger-ui-dist/package.json'));
}

function cargarActivo(nombre: string): Buffer {
  let contenido = cacheActivos.get(nombre);
  if (!contenido) {
    contenido = readFileSync(join(carpetaSwaggerUi(), nombre));
    cacheActivos.set(nombre, contenido);
  }
  return contenido;
}

function noPermitido(res: ServerResponse): void {
  res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify({ error: 'Método no permitido' }));
}

/**
 * Documentación OpenAPI (e4.2). Es pública y de solo lectura:
 *   GET /api/docs         Swagger UI
 *   GET /api/docs-json    especificación OpenAPI 3.0 en JSON
 * Devuelve true si la petición era de este módulo y ya fue respondida.
 */
export function manejarDocs(req: IncomingMessage, res: ServerResponse, path: string): boolean {
  const esDocs = path === '/api/docs' || path === '/api/docs/';
  const esJson = path === '/api/docs-json' || path === '/api/docs.json';
  const activo = path.startsWith('/api/docs/') ? path.slice('/api/docs/'.length) : '';
  if (!esDocs && !esJson && !(activo in ACTIVOS)) return false;

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    noPermitido(res);
    return true;
  }
  const soloCabecera = req.method === 'HEAD';

  if (esJson) {
    especificacion ??= JSON.stringify(construirEspecificacion());
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(soloCabecera ? undefined : especificacion);
  } else if (esDocs) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(soloCabecera ? undefined : PAGINA);
  } else {
    res.writeHead(200, {
      'Content-Type': ACTIVOS[activo],
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(soloCabecera ? undefined : cargarActivo(activo));
  }
  return true;
}
