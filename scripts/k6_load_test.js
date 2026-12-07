import http from 'k6/http';
import { check, sleep } from 'k6';
import { Trend, Gauge } from 'k6/metrics';

/*
 * Evaluación de rendimiento de Abastos Soft (e5.2).
 *
 * Escenarios:
 *   1. carga_sostenida: 100 usuarios virtuales concurrentes durante 60 s.
 *   2. pico_subito:     de 0 a 250 usuarios virtuales en 5 s (spike test), se mantienen 20 s y bajan.
 *   3. monitor:         1 usuario que consulta /api/v1/metricas cada 2 s (pool de PostgreSQL).
 *
 * Umbrales (la prueba falla si no se cumplen):
 *   - 95 % de las peticiones en menos de 200 ms y menos de 1 % de errores.
 *   - Pool de PostgreSQL: ningún momento por encima del 90 % de conexiones y sin cola de espera.
 *   - Cache Hit Ratio superior al 80 % durante la prueba.
 *
 * Uso:
 *   k6 run scripts/k6_load_test.js
 *   k6 run -e TARGET_URL=http://localhost:3000 -e K6_EMAIL=... -e K6_PASSWORD=... scripts/k6_load_test.js
 * Las métricas del pool y de la caché necesitan un administrador (K6_ADMIN_EMAIL / K6_ADMIN_PASSWORD).
 * Se crea con: npm run crear-admin -- k6.admin@abastos.test K6Admin12345!
 * Sin administrador la prueba corre igual, pero sin esas dos verificaciones.
 * Al terminar se escribe el reporte en docs/k6_reporte.md y docs/k6_reporte.json.
 */

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:3000';
const EMAIL = __ENV.K6_EMAIL || 'k6.carga@abastos.test';
const PASSWORD = __ENV.K6_PASSWORD || 'K6Carga12345!';
const ADMIN_EMAIL = __ENV.K6_ADMIN_EMAIL || 'k6.admin@abastos.test';
const ADMIN_PASSWORD = __ENV.K6_ADMIN_PASSWORD || 'K6Admin12345!';
const JSON_HEADERS = { headers: { 'Content-Type': 'application/json' } };

// Métricas propias para el pool de PostgreSQL y la caché
const pgUsoPorcentaje = new Trend('pg_conexiones_uso_pct');
const pgEsperando = new Trend('pg_pool_esperando');
const cacheHitRatio = new Gauge('cache_hit_ratio');

const monitorActivo = Boolean(__ENV.K6_SIN_MONITOR) === false;

export const options = {
  scenarios: {
    carga_sostenida: {
      executor: 'constant-vus',
      exec: 'cargaSostenida',
      vus: 100,
      duration: '60s',
      tags: { escenario: 'sostenida' },
    },
    pico_subito: {
      executor: 'ramping-vus',
      exec: 'picoSubito',
      startVUs: 0,
      stages: [
        { duration: '5s', target: 250 },
        { duration: '20s', target: 250 },
        { duration: '5s', target: 0 },
      ],
      startTime: '70s',
      gracefulRampDown: '5s',
      tags: { escenario: 'pico' },
    },
    ...(monitorActivo
      ? {
          monitor: {
            executor: 'constant-vus',
            exec: 'monitorPool',
            vus: 1,
            duration: '100s',
            tags: { escenario: 'monitor' },
          },
        }
      : {}),
  },
  thresholds: {
    http_req_duration: ['p(95)<200'],
    http_req_failed: ['rate<0.01'],
    'http_req_duration{escenario:sostenida}': ['p(95)<200'],
    'http_req_failed{escenario:sostenida}': ['rate<0.01'],
    'http_req_duration{escenario:pico}': ['p(95)<200'],
    'http_req_failed{escenario:pico}': ['rate<0.01'],
    checks: ['rate>0.99'],
    pg_conexiones_uso_pct: ['max<90'],
    pg_pool_esperando: ['max<5'],
    cache_hit_ratio: ['value>0.8'],
  },
};

function iniciarSesion(email, password, crearSiNoExiste) {
  const credenciales = JSON.stringify({ email, password });
  let res = http.post(`${BASE_URL}/api/v1/auth/login`, credenciales, JSON_HEADERS);
  if (res.status === 401 && crearSiNoExiste) {
    // Primera ejecución: crea el usuario de pruebas y vuelve a iniciar sesión
    http.post(
      `${BASE_URL}/api/v1/auth/register`,
      JSON.stringify({ nombre: 'Usuario k6', email, password }),
      JSON_HEADERS,
    );
    res = http.post(`${BASE_URL}/api/v1/auth/login`, credenciales, JSON_HEADERS);
  }
  return res;
}

function leerMetricas(tokenAdmin) {
  if (!tokenAdmin) return null;
  const res = http.get(`${BASE_URL}/api/v1/metricas`, {
    headers: { Authorization: `Bearer ${tokenAdmin}` },
    tags: { escenario: 'monitor', nombre: 'metricas' },
  });
  return res.status === 200 ? res.json() : null;
}

export function setup() {
  const res = iniciarSesion(EMAIL, PASSWORD, true);
  const ok = check(res, { 'login exitoso (200)': (r) => r.status === 200 });
  if (!ok) {
    throw new Error(`No se pudo iniciar sesión para la prueba de carga (status ${res.status})`);
  }

  // Administrador (opcional): permite leer las métricas del pool y de la caché
  let tokenAdmin = null;
  if (monitorActivo) {
    const resAdmin = iniciarSesion(ADMIN_EMAIL, ADMIN_PASSWORD, false);
    if (resAdmin.status === 200) tokenAdmin = resAdmin.json('accessToken');
    else console.warn(`Sin administrador (${resAdmin.status}): no se medirá el pool ni la caché.`);
  }
  const antes = leerMetricas(tokenAdmin);
  const token = res.json('accessToken');

  // Identificadores reales del catálogo para consultar por id (lectura con caché por recurso)
  const catalogo = http.get(`${BASE_URL}/api/v1/productoagricolas?page=1&limit=20`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const ids = catalogo.status === 200 ? catalogo.json('data').map((p) => p.id) : [];
  return { token, tokenAdmin, ids, cacheAntes: antes ? antes.cache : null };
}

// Mezcla de lecturas con caché Redis, búsquedas con índices y salud del servicio
function recorrido(datos) {
  const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${datos.token}` };
  const pagina = 1 + Math.floor(Math.random() * 3);

  const resHealth = http.get(`${BASE_URL}/api/v1/health`, { headers });
  check(resHealth, { 'health responde 200': (r) => r.status === 200 });

  const resCatalogo = http.get(`${BASE_URL}/api/v1/productoagricolas?page=${pagina}&limit=20`, {
    headers,
  });
  check(resCatalogo, { 'catálogo responde 200': (r) => r.status === 200 });

  const resBusqueda = http.get(`${BASE_URL}/api/v1/productoagricolas?nombre=a&limit=10`, {
    headers,
  });
  check(resBusqueda, { 'búsqueda responde 200': (r) => r.status === 200 });

  if (datos.ids.length > 0) {
    const id = datos.ids[Math.floor(Math.random() * datos.ids.length)];
    const resDetalle = http.get(`${BASE_URL}/api/v1/productoagricolas/${id}`, {
      headers,
      tags: { name: 'GET /api/v1/productoagricolas/{id}' },
    });
    check(resDetalle, { 'detalle de producto responde 200': (r) => r.status === 200 });
  }

  const resPublico = http.get(`${BASE_URL}/api/v1/productos?page=1&limit=10`);
  check(resPublico, { 'catálogo público responde 200': (r) => r.status === 200 });

  sleep(1);
}

export function cargaSostenida(datos) {
  recorrido(datos);
}

export function picoSubito(datos) {
  recorrido(datos);
}

export function monitorPool(datos) {
  const m = leerMetricas(datos.tokenAdmin);
  if (m) {
    pgUsoPorcentaje.add(m.postgres.usoPorcentaje);
    pgEsperando.add(m.postgres.pool.esperando);
  }
  sleep(2);
}

export function teardown(datos) {
  const despues = leerMetricas(datos.tokenAdmin);
  if (!despues || !datos.cacheAntes) return;
  const hits = despues.cache.hits - datos.cacheAntes.hits;
  const misses = despues.cache.misses - datos.cacheAntes.misses;
  const total = hits + misses;
  if (total > 0) cacheHitRatio.add(hits / total);
}

function valor(metrica, estadistico) {
  const v = metrica && metrica.values ? metrica.values[estadistico] : undefined;
  return v === undefined ? 'n/d' : Number(v).toFixed(2);
}

export function handleSummary(data) {
  const m = data.metrics;
  const umbrales = [];
  for (const [nombre, metrica] of Object.entries(m)) {
    for (const [umbral, resultado] of Object.entries(metrica.thresholds || {})) {
      umbrales.push(`| \`${nombre}\` | \`${umbral}\` | ${resultado.ok ? 'cumple' : 'NO cumple'} |`);
    }
  }
  const fila = (etiqueta, metrica, est) => `| ${etiqueta} | ${valor(m[metrica], est)} |`;
  const reporte = [
    '# Reporte de rendimiento k6 - Abastos Soft',
    '',
    `Servidor evaluado: ${BASE_URL}`,
    '',
    '## Resultados',
    '',
    '| Métrica | Valor |',
    '| --- | --- |',
    fila('Peticiones totales', 'http_reqs', 'count'),
    fila('Peticiones por segundo', 'http_reqs', 'rate'),
    fila('Latencia p(95) global (ms)', 'http_req_duration', 'p(95)'),
    fila('Latencia p(95) carga sostenida (ms)', 'http_req_duration{escenario:sostenida}', 'p(95)'),
    fila('Latencia p(95) pico súbito (ms)', 'http_req_duration{escenario:pico}', 'p(95)'),
    fila('Latencia promedio (ms)', 'http_req_duration', 'avg'),
    fila('Latencia máxima (ms)', 'http_req_duration', 'max'),
    fila('Tasa de error', 'http_req_failed', 'rate'),
    fila('Usuarios virtuales máximos', 'vus_max', 'max'),
    fila('Uso máximo de conexiones PostgreSQL (%)', 'pg_conexiones_uso_pct', 'max'),
    fila('Máximo de peticiones esperando conexión', 'pg_pool_esperando', 'max'),
    fila('Cache Hit Ratio (0 a 1)', 'cache_hit_ratio', 'value'),
    '',
    '## Umbrales',
    '',
    '| Métrica | Umbral | Resultado |',
    '| --- | --- | --- |',
    ...umbrales,
    '',
  ].join('\n');

  return {
    stdout: `\n${reporte}\n`,
    'docs/k6_reporte.md': reporte,
    'docs/k6_reporte.json': JSON.stringify(data, null, 2),
  };
}
