# Abastos Soft - Bodega Central de Abastos

Backend de una bodega de la Central de Abastos de Iztapalapa (CDMX): recibe mercancía de productores
a **consignación**, la vende de **mayoreo**, **liquida** a cada productor (comisión, mermas, anticipos y
descuentos) y ofrece **reportes analíticos** para el dueño.

Proyecto de la materia Desarrollo Backend de Aplicaciones (UAS, Facultad de Ingeniería Mochis).

**Versión 1.0.0** · Node.js 20+ · TypeScript estricto · PostgreSQL · Redis

## Contenido

- [Qué incluye](#qué-incluye)
- [Arquitectura](#arquitectura)
- [Puesta en marcha](#puesta-en-marcha)
- [Variables de entorno](#variables-de-entorno)
- [Documentación de la API](#documentación-de-la-api)
- [Roles y permisos](#roles-y-permisos)
- [Pruebas](#pruebas)
- [Rendimiento con k6](#rendimiento-con-k6)
- [Seguridad](#seguridad)
- [Respaldos de la base de datos](#respaldos-de-la-base-de-datos)
- [Scripts de npm](#scripts-de-npm)

## Qué incluye

| Área | Detalle |
| --- | --- |
| Servidor | HTTP nativo de Node.js con enrutador propio, `cluster` (un worker por núcleo) y apagado ordenado |
| Autenticación | JWT de acceso y de renovación, hash de contraseñas con bcrypt, cierre de sesión con lista negra en Redis |
| Negocio | Productores, productos, entradas de consignación con lotes, ventas de mayoreo y liquidaciones |
| Transacciones | Entrada con lotes, venta y liquidación son operaciones atómicas; las ventas bloquean el lote (`SELECT ... FOR UPDATE`) |
| Máquina de estados | `En_Anden` → `Pesada_Aprobada` → `En_Venta_Bodega` → `Vendida_Total` → `Liquidada_Productor` |
| Caché | Redis con patrón Cache-Aside, invalidación en cada cambio y protección contra estampida de caché |
| Notificaciones | Cola BullMQ con reintentos, *backoff* y DLQ; bandeja por usuario |
| Trazabilidad | Bitácora inmutable (`audit_logs`), eventos de dominio y proyección CQRS |
| Reportes | Analítica (Pareto ABC, atípicos, tendencia y proyección), balances y exportación a Excel y PDF en Worker Threads |
| Documentación | OpenAPI 3.0 con Swagger UI generada desde los mismos esquemas Zod que validan la API |
| Operación | Docker Compose, respaldo automatizado de PostgreSQL, métricas del pool y de la caché |

## Arquitectura

Clean Architecture: las dependencias apuntan siempre hacia el dominio.

```
src/
  domain/          entidades, reglas de negocio puras, máquina de estados, estadística de reportes
  application/     servicios y casos de uso, puertos (interfaces) y errores de aplicación
  infrastructure/  PostgreSQL, TypeORM, Redis, BullMQ, JWT, Worker Threads, Excel y PDF
  interface/       rutas HTTP, DTOs con Zod, middlewares de autenticación y OpenAPI
  composition.ts   ensamblado de dependencias (inyección manual)
  server.ts        cluster y arranque
```

Flujo de una petición: `router` → ruta → validación Zod → servicio → repositorio → PostgreSQL (con Redis
delante en las lecturas).

## Puesta en marcha

Requisitos: Node.js 20 o superior, Docker y Docker Compose.

```bash
# 1. Dependencias y configuración
npm install
cp .env.example .env          # en PowerShell: Copy-Item .env.example .env

# 2. Base de datos y Redis
docker compose up -d postgres redis

# 3. Datos de demostración (opcional) y un administrador
npm run sembrar
npm run crear-admin -- admin@abastos.test Contrasena123

# 4. Servidor de desarrollo en http://localhost:3000
npm run dev
```

Todo en contenedores (API, PostgreSQL, Redis y respaldos):

```bash
docker compose up --build
```

Producción local sin Docker: `npm run build` y luego `npm start`.

## Variables de entorno

Las principales están en `.env.example`:

| Variable | Para qué sirve |
| --- | --- |
| `PORT` | Puerto de la API (3000) |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Conexión a PostgreSQL |
| `DB_POOL_MAX` | Conexiones máximas por pool y por worker (por defecto se reparten ~80 entre todos los núcleos) |
| `REDIS_URL` | Conexión a Redis |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Secretos de firma. **Cámbialos en producción** |
| `JWT_EXPIRES_IN`, `JWT_REFRESH_EXPIRES_IN` | Vigencia de los tokens (15m y 7d) |
| `COMISION_BODEGA_PORCENTAJE` | Comisión por defecto de la bodega |
| `LOGIN_MAX_INTENTOS`, `LOGIN_VENTANA_SEGUNDOS` | Límite de intentos fallidos de login (5 por 60 s) |
| `REPORTES_*` | Límites, caché e hilos de los reportes |
| `RESPALDO_INTERVALO_HORAS`, `RESPALDO_RETENCION_DIAS` | Respaldo automatizado de la base |

## Documentación de la API

Con el servidor en marcha:

- Swagger UI interactivo: <http://localhost:3000/api/docs>
- Especificación OpenAPI 3.0 en JSON: <http://localhost:3000/api/docs-json>

Para probar rutas protegidas: inicia sesión en `POST /api/v1/auth/login`, copia el `accessToken`, pulsa
**Authorize** y pégalo.

Grupos de rutas (todas bajo `/api/v1`):

| Grupo | Rutas |
| --- | --- |
| Sistema | `GET /health`, `GET /metricas` |
| Autenticación | `POST /auth/register`, `/auth/login`, `/auth/refresh-token`, `/auth/logout`, `GET /auth/me`, `GET /usuarios` |
| Catálogo público | `GET /productos` |
| Recursos (CRUD con paginación, filtros y orden) | `/productores`, `/productoagricolas`, `/entradaconsignaciones`, `/tarimalotes`, `/ventamayoreos`, `/liquidacionproductores` |
| Operaciones transaccionales | `POST /entradas`, `/ventas-mayoreo`, `/liquidaciones` |
| Estados | `PATCH /entradaconsignaciones/{id}/estado` y atajos por estado |
| Notificaciones | `/notificaciones`, `/notificaciones/unread-count`, `/notificaciones/{id}/leida`, `/notificaciones/leer-todas` |
| Trazabilidad | `/audit-logs`, `/eventos`, `/proyecciones/entradas` |
| Reportes | `/reportes/analitica`, `/reportes/balance`, `/reportes/balance-bodega`, `/reportes/exportar/excel`, `/reportes/exportar/pdf` |

Las listas aceptan `page`, `limit`, `sortBy`, `order` y filtros propios de cada recurso, y responden
`{ data, page, limit, total, totalPages, pagination }`.

## Roles y permisos

| Rol | Puede |
| --- | --- |
| `administrador_bodega` | Todo, incluidas liquidaciones, bitácora, reportes, usuarios y métricas |
| `cajero_bascula` | Registrar ventas, consultar catálogos y ver reportes de analítica y balance |
| `encargado_anden` | Registrar entradas y lotes y avanzar el estado de recepción |
| `productor` | Rol del registro público: consulta el catálogo y su propia bandeja de notificaciones |

## Pruebas

```bash
npm test                                   # Jest + Supertest (requiere postgres y redis)
npm run test:coverage                      # con reporte de cobertura
npm run smoke                              # pruebas de humo, con el servidor en marcha
node scripts/security_robustness_test.js   # ataques de seguridad contra el servidor en marcha
```

Las pruebas de integración usan la base `<DB_NAME>_test` y la base lógica 15 de Redis, así que nunca tocan
los datos de desarrollo.

## Rendimiento con k6

`scripts/k6_load_test.js` define tres escenarios contra un servidor en marcha:

1. **Carga sostenida:** 100 usuarios virtuales concurrentes durante 60 s.
2. **Pico súbito:** de 0 a 250 usuarios virtuales en 5 s, se mantienen 20 s.
3. **Monitor:** consulta `GET /api/v1/metricas` cada 2 s para vigilar el pool de PostgreSQL.

Umbrales: p(95) de latencia menor a 200 ms, errores menores al 1 %, uso del pool de PostgreSQL menor al
90 % sin cola de espera, y *Cache Hit Ratio* superior al 80 %.

```bash
npm run crear-admin -- k6.admin@abastos.test K6Admin12345!   # una sola vez, para las métricas
npm run build && npm start                                    # servidor en modo producción (cluster)
k6 run scripts/k6_load_test.js
```

Al terminar escribe el reporte en `docs/k6_reporte.md` y `docs/k6_reporte.json`. Sin administrador la prueba
corre igual, pero sin medir el pool ni la caché (`-e K6_SIN_MONITOR=1` desactiva el monitor).

## Seguridad

- **BOLA / IDOR:** cada usuario solo ve y modifica sus propios objetos; los roles se validan en cada ruta.
- **JWT:** firma HS256 obligatoria, rechazo de tokens alterados, expirados o con algoritmo `none`, tipos de
  token separados (acceso y renovación) y revocación en Redis al cerrar sesión.
- **Fuerza bruta:** el login responde `429` con `Retry-After` tras 5 intentos fallidos.
- **Validación estricta:** los DTOs de Zod rechazan campos desconocidos, faltantes o de tipo incorrecto.
- **Cabeceras OWASP:** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, sin `X-Powered-By`.
- **Límite de carga:** cuerpos mayores a 1 MB responden `413`.
- **Concurrencia:** el stock se protege con bloqueos de fila y el cache evita consultas idénticas simultáneas.

## Respaldos de la base de datos

El servicio `respaldo` de Docker Compose hace un `pg_dump` comprimido al arrancar y luego cada 24 horas en
`./respaldos`, y conserva 7 días. Para restaurar:

```bash
sh scripts/restaurar_db.sh respaldos/backend_db_AAAAMMDD_HHMMSS.dump backend_db
```

## Scripts de npm

| Comando | Qué hace |
| --- | --- |
| `npm run dev` | Servidor de desarrollo con recarga |
| `npm run build` / `npm start` | Compila a `dist/` y arranca en modo producción |
| `npm run lint` / `npm run format` | ESLint y Prettier |
| `npm test` / `npm run test:coverage` | Pruebas y cobertura |
| `npm run smoke` | Pruebas de humo del entregable |
| `npm run sembrar` | Datos de demostración |
| `npm run crear-admin -- correo clave` | Crea un administrador |
