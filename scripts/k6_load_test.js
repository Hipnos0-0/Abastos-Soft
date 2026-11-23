import http from 'k6/http';
import { check, sleep } from 'k6';

// Prueba de carga con autenticación real: setup() inicia sesión una sola vez y
// reparte el token JWT a todos los usuarios virtuales (Authorization: Bearer).
// Uso: k6 run -e TARGET_URL=http://localhost:3000 -e K6_EMAIL=... -e K6_PASSWORD=... scripts/k6_load_test.js
export const options = {
  stages: [
    { duration: '10s', target: 20 },
    { duration: '30s', target: 50 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
  },
};

const BASE_URL = __ENV.TARGET_URL || 'http://localhost:3000';
const EMAIL = __ENV.K6_EMAIL || 'k6.carga@abastos.test';
const PASSWORD = __ENV.K6_PASSWORD || 'K6Carga12345!';
const JSON_HEADERS = { headers: { 'Content-Type': 'application/json' } };

export function setup() {
  const credenciales = JSON.stringify({ email: EMAIL, password: PASSWORD });
  let res = http.post(`${BASE_URL}/api/v1/auth/login`, credenciales, JSON_HEADERS);
  if (res.status === 401) {
    // Primera ejecución: crea el usuario de pruebas y vuelve a iniciar sesión
    http.post(
      `${BASE_URL}/api/v1/auth/register`,
      JSON.stringify({ nombre: 'Usuario k6', email: EMAIL, password: PASSWORD }),
      JSON_HEADERS,
    );
    res = http.post(`${BASE_URL}/api/v1/auth/login`, credenciales, JSON_HEADERS);
  }
  const ok = check(res, { 'login exitoso (200)': (r) => r.status === 200 });
  if (!ok) {
    throw new Error(`No se pudo iniciar sesión para la prueba de carga (status ${res.status})`);
  }
  return { token: res.json('accessToken') };
}

export default function (datos) {
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${datos.token}`,
  };

  // 1. Disponibilidad
  const resHealth = http.get(`${BASE_URL}/api/v1/health`, { headers });
  check(resHealth, {
    'Health Check responde 200': (r) => r.status === 200,
  });

  // 2. Catálogo autenticado con caché Redis (lectura intensiva)
  const resCatalogo = http.get(`${BASE_URL}/api/v1/productoagricolas?page=1&limit=20`, { headers });
  check(resCatalogo, {
    'Catálogo de productos responde 200': (r) => r.status === 200,
    'Catálogo de productos latencia < 150ms': (r) => r.timings.duration < 150,
  });

  // 3. Búsqueda con filtros (índices B-Tree)
  const resBusqueda = http.get(`${BASE_URL}/api/v1/productoagricolas?nombre=a&limit=10`, { headers });
  check(resBusqueda, {
    'Búsqueda de productos responde 200': (r) => r.status === 200,
  });

  sleep(1);
}
