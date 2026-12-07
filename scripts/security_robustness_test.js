/**
 * Pruebas de seguridad y robustez de Abastos Soft (versión final 1.0.0).
 *
 * Ataca un servidor que ya esté corriendo y verifica las defensas de la API:
 * cabeceras OWASP, JWT (firma, expiración, algoritmo "none", revocación), BOLA/IDOR,
 * asignación masiva, validación estricta, límite de carga, inyección SQL,
 * condiciones de carrera y fuerza bruta en el login.
 *
 * Uso:
 *   node scripts/security_robustness_test.js
 *   HOST=localhost PORT=3000 node scripts/security_robustness_test.js
 * Termina con código 0 si todas las defensas responden bien y 1 si alguna falla.
 * La última prueba (fuerza bruta) bloquea durante un minuto el login de un correo inventado.
 */

const http = require('http');
const crypto = require('crypto');

const HOST = process.env.HOST || 'localhost';
const PORT = process.env.PORT || 3000;
const CLAVE = 'ClaveSegura12345';

function peticion(metodo, ruta, { cuerpo, token, cabeceras = {}, crudo } = {}) {
  return new Promise((resolver, rechazar) => {
    const datos = crudo ?? (cuerpo === undefined ? null : JSON.stringify(cuerpo));
    const req = http.request(
      {
        host: HOST,
        port: PORT,
        method: metodo,
        path: ruta,
        headers: {
          ...(datos !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(datos) } : {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...cabeceras,
        },
      },
      (res) => {
        let texto = '';
        res.on('data', (parte) => (texto += parte));
        res.on('end', () => {
          let json = null;
          try {
            json = JSON.parse(texto);
          } catch (_) {
            /* respuesta no JSON */
          }
          resolver({ status: res.statusCode, headers: res.headers, json, texto });
        });
      },
    );
    req.setTimeout(8000, () => req.destroy(new Error('TIMEOUT')));
    req.on('error', rechazar);
    if (datos !== null) req.write(datos);
    req.end();
  });
}

const base64url = (objeto) => Buffer.from(JSON.stringify(objeto)).toString('base64url');

function firmarHS256(payload, secreto) {
  const cabecera = base64url({ alg: 'HS256', typ: 'JWT' });
  const carga = base64url(payload);
  const firma = crypto.createHmac('sha256', secreto).update(`${cabecera}.${carga}`).digest('base64url');
  return `${cabecera}.${carga}.${firma}`;
}

async function nuevaSesion() {
  const email = `seg-${crypto.randomUUID()}@pruebas.test`;
  const alta = await peticion('POST', '/api/v1/auth/register', { cuerpo: { nombre: 'Prueba Seguridad', email, password: CLAVE } });
  const login = await peticion('POST', '/api/v1/auth/login', { cuerpo: { email, password: CLAVE } });
  if (alta.status !== 201 || login.status !== 200) {
    throw new Error(`No se pudo crear la sesión de prueba (registro ${alta.status}, login ${login.status})`);
  }
  return { email, accessToken: login.json.accessToken, refreshToken: login.json.refreshToken };
}

const resultados = [];
async function prueba(nombre, funcion) {
  try {
    const detalle = await funcion();
    resultados.push({ nombre, ok: detalle === true || detalle === undefined, detalle: typeof detalle === 'string' ? detalle : '' });
  } catch (error) {
    resultados.push({ nombre, ok: false, detalle: `Excepción: ${error.message}` });
  }
  const ultimo = resultados[resultados.length - 1];
  console.log(`  [${ultimo.ok ? '✓ PASS' : '✗ FAIL'}] ${nombre}${ultimo.ok || !ultimo.detalle ? '' : ` -> ${ultimo.detalle}`}`);
}

const esperar = (nombre, real, esperado) =>
  Array.isArray(esperado) ? (esperado.includes(real) ? true : `${nombre}: ${real}, se esperaba ${esperado.join(' o ')}`) : real === esperado ? true : `${nombre}: ${real}, se esperaba ${esperado}`;

async function main() {
  console.log('\n' + '='.repeat(80));
  console.log('   PRUEBAS DE SEGURIDAD Y ROBUSTEZ · ABASTOS SOFT 1.0.0');
  console.log('='.repeat(80));
  console.log(`  * Servidor: http://${HOST}:${PORT}\n`);

  const salud = await peticion('GET', '/api/v1/health').catch(() => null);
  if (!salud || salud.status !== 200) {
    console.error('El servidor no responde. Arráncalo con `npm run dev` o `npm start` y repite.');
    process.exit(1);
  }

  console.log('--- CABECERAS Y EXPOSICIÓN ---');
  await prueba('Cabeceras OWASP: nosniff, X-Frame-Options DENY y sin X-Powered-By', async () => {
    const r = await peticion('GET', '/api/v1/health');
    if (r.headers['x-content-type-options'] !== 'nosniff') return 'falta X-Content-Type-Options: nosniff';
    if (r.headers['x-frame-options'] !== 'DENY') return 'falta X-Frame-Options: DENY';
    if (r.headers['x-powered-by']) return 'expone X-Powered-By';
    return true;
  });
  await prueba('Las cabeceras de seguridad también están en los errores (404)', async () => {
    const r = await peticion('GET', '/ruta-que-no-existe');
    return r.headers['x-content-type-options'] === 'nosniff' || 'el 404 no lleva cabeceras de seguridad';
  });
  await prueba('Los errores no filtran trazas internas (stack)', async () => {
    const r = await peticion('POST', '/api/v1/auth/login', { crudo: '{"email": ' });
    return !/\bat .*\.(ts|js):\d+/.test(r.texto) || 'la respuesta contiene una traza de pila';
  });

  console.log('\n--- AUTENTICACIÓN Y JWT ---');
  const sesion = await nuevaSesion();
  await prueba('Ruta protegida sin token responde 401', async () => esperar('estado', (await peticion('GET', '/api/v1/productores')).status, 401));
  await prueba('Token corrupto responde 401', async () => esperar('estado', (await peticion('GET', '/api/v1/auth/me', { token: 'esto.no.es.un.jwt' })).status, 401));
  await prueba('Token con la firma alterada responde 401', async () => {
    const [cabecera, carga] = sesion.accessToken.split('.');
    return esperar('estado', (await peticion('GET', '/api/v1/auth/me', { token: `${cabecera}.${carga}.${'A'.repeat(43)}` })).status, 401);
  });
  await prueba('Token firmado con otro secreto responde 401', async () => {
    const falso = firmarHS256({ sub: '1', rol: 'administrador_bodega', tipo: 'acceso', exp: Math.floor(Date.now() / 1000) + 600 }, 'otro-secreto');
    return esperar('estado', (await peticion('GET', '/api/v1/usuarios', { token: falso })).status, 401);
  });
  await prueba('Token expirado responde 401', async () => {
    const vencido = firmarHS256({ sub: '1', rol: 'administrador_bodega', tipo: 'acceso', exp: Math.floor(Date.now() / 1000) - 60 }, 'otro-secreto');
    return esperar('estado', (await peticion('GET', '/api/v1/usuarios', { token: vencido })).status, 401);
  });
  await prueba('Token con algoritmo "none" responde 401', async () => {
    const sinFirma = `${base64url({ alg: 'none', typ: 'JWT' })}.${base64url({ sub: '1', rol: 'administrador_bodega', exp: Math.floor(Date.now() / 1000) + 600 })}.`;
    return esperar('estado', (await peticion('GET', '/api/v1/usuarios', { token: sinFirma })).status, 401);
  });
  await prueba('Un token de renovación no sirve como token de acceso (401)', async () =>
    esperar('estado', (await peticion('GET', '/api/v1/auth/me', { token: sesion.refreshToken })).status, 401));
  await prueba('Logout revoca el token: la siguiente petición responde 401', async () => {
    const otra = await nuevaSesion();
    const antes = await peticion('GET', '/api/v1/auth/me', { token: otra.accessToken });
    const salida = await peticion('POST', '/api/v1/auth/logout', { token: otra.accessToken, cuerpo: {} });
    const despues = await peticion('GET', '/api/v1/auth/me', { token: otra.accessToken });
    if (antes.status !== 200 || salida.status !== 200) return `antes ${antes.status}, logout ${salida.status}`;
    return esperar('estado tras logout', despues.status, 401);
  });

  console.log('\n--- BOLA / IDOR Y CONTROL DE ROLES ---');
  await prueba('Un productor no puede listar usuarios ni la bitácora (403)', async () => {
    const a = (await peticion('GET', '/api/v1/usuarios', { token: sesion.accessToken })).status;
    const b = (await peticion('GET', '/api/v1/audit-logs', { token: sesion.accessToken })).status;
    return a === 403 && b === 403 ? true : `usuarios ${a}, audit-logs ${b}`;
  });
  await prueba('Un productor no puede modificar ni borrar recursos de otros (403)', async () => {
    const a = (await peticion('PATCH', '/api/v1/productores/1', { token: sesion.accessToken, cuerpo: { nombre: 'Hackeado' } })).status;
    const b = (await peticion('DELETE', '/api/v1/productores/1', { token: sesion.accessToken })).status;
    return a === 403 && b === 403 ? true : `PATCH ${a}, DELETE ${b}`;
  });
  await prueba('Un productor no puede leer métricas internas (403)', async () =>
    esperar('estado', (await peticion('GET', '/api/v1/metricas', { token: sesion.accessToken })).status, 403));
  await prueba('IDs manipulados no devuelven datos ni 500', async () => {
    for (const id of ['abc', '0', '-1', '99999999999999999999', '1%20OR%201=1', '../../etc/passwd']) {
      const r = await peticion('GET', `/api/v1/productoagricolas/${id}`, { token: sesion.accessToken });
      if (![400, 404].includes(r.status)) return `id "${id}" respondió ${r.status}`;
    }
    return true;
  });
  await prueba('No se puede marcar como leída una notificación inexistente o ajena (404)', async () =>
    esperar('estado', (await peticion('PATCH', '/api/v1/notificaciones/2147483647/leida', { token: sesion.accessToken })).status, 404));

  console.log('\n--- VALIDACIÓN Y ASIGNACIÓN MASIVA ---');
  await prueba('El registro rechaza elegir el rol (400) y no crea la cuenta', async () => {
    const email = `intruso-${crypto.randomUUID()}@pruebas.test`;
    const r = await peticion('POST', '/api/v1/auth/register', { cuerpo: { nombre: 'Intruso', email, password: CLAVE, rol: 'administrador_bodega' } });
    const login = await peticion('POST', '/api/v1/auth/login', { cuerpo: { email, password: CLAVE } });
    return r.status === 400 && login.status === 401 ? true : `registro ${r.status}, login ${login.status}`;
  });
  await prueba('Campos desconocidos, faltantes o de tipo incorrecto responden 400/422', async () => {
    const casos = [{ email: 'a@b.test', password: CLAVE, admin: true }, { email: 'a@b.test' }, { email: 123, password: CLAVE }, []];
    for (const cuerpo of casos) {
      const r = await peticion('POST', '/api/v1/auth/login', { cuerpo });
      if (![400, 422].includes(r.status)) return `${JSON.stringify(cuerpo)} respondió ${r.status}`;
    }
    return true;
  });
  await prueba('JSON mal formado responde 400', async () =>
    esperar('estado', (await peticion('POST', '/api/v1/auth/login', { crudo: '{"email": ' })).status, 400));
  await prueba('Cuerpo mayor al límite responde 413', async () => {
    const grande = JSON.stringify({ email: 'a@b.test', password: 'x'.repeat(1_200_000) });
    try {
      return esperar('estado', (await peticion('POST', '/api/v1/auth/login', { crudo: grande })).status, 413);
    } catch (error) {
      // El servidor puede cerrar la conexión apenas rechaza el cuerpo: también es un rechazo válido
      return /ECONNRESET|EPIPE/.test(error.message) ? true : error.message;
    }
  });
  await prueba('Inyección SQL en filtros no provoca errores 500', async () => {
    for (const valor of ["' OR 1=1 --", "'; DROP TABLE productores; --", '%27%20UNION%20SELECT%20NULL--']) {
      const r = await peticion('GET', `/api/v1/productoagricolas?nombre=${encodeURIComponent(valor)}`, { token: sesion.accessToken });
      if (r.status >= 500) return `"${valor}" respondió ${r.status}`;
    }
    return true;
  });
  await prueba('Parámetros de paginación absurdos responden 400 y no 500', async () => {
    for (const query of ['page=-1', 'limit=100000', 'limit=abc', 'sortBy=password;--', 'order=SIDEWAYS']) {
      const r = await peticion('GET', `/api/v1/productoagricolas?${query}`, { token: sesion.accessToken });
      if (r.status >= 500) return `${query} respondió ${r.status}`;
    }
    return true;
  });

  console.log('\n--- CONCURRENCIA ---');
  await prueba('10 registros simultáneos del mismo correo crean una sola cuenta (sin 500)', async () => {
    const email = `carrera-${crypto.randomUUID()}@pruebas.test`;
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () => peticion('POST', '/api/v1/auth/register', { cuerpo: { nombre: 'Carrera', email, password: CLAVE } })),
    );
    const estados = respuestas.map((r) => r.status);
    const creadas = estados.filter((s) => s === 201).length;
    return creadas === 1 && !estados.some((s) => s >= 500) ? true : `estados ${estados.join(',')}`;
  });

  console.log('\n--- FUERZA BRUTA (rate limiting) ---');
  await prueba('Tras 5 intentos fallidos el login responde 429 con Retry-After', async () => {
    const email = `fuerza-bruta-${crypto.randomUUID()}@pruebas.test`;
    const estados = [];
    let ultimo;
    for (let i = 0; i < 7; i++) {
      ultimo = await peticion('POST', '/api/v1/auth/login', { cuerpo: { email, password: 'incorrecta' } });
      estados.push(ultimo.status);
    }
    if (!estados.includes(429)) return `estados ${estados.join(',')}`;
    return Number(ultimo.headers['retry-after']) > 0 ? true : 'el 429 no incluye Retry-After';
  });

  const fallidas = resultados.filter((r) => !r.ok);
  console.log('\n' + '='.repeat(80));
  console.log(`  * Pruebas superadas: ${resultados.length - fallidas.length} de ${resultados.length}`);
  console.log(fallidas.length === 0 ? '  [ESTADO: APROBADO] Todas las defensas responden como se espera.' : `  [ESTADO: REPROBADO] ${fallidas.length} defensa(s) fallaron.`);
  console.log('='.repeat(80) + '\n');
  process.exit(fallidas.length === 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('Error inesperado:', error.message);
  process.exit(1);
});
