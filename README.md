# Abastos Soft

Sistema de software para la gestión y administración de una bodega de la **Central de Abastos de Iztapalapa**.

## Descripción

El proyecto busca digitalizar las operaciones diarias de una bodega de la Central de Abastos: venta de cajas de fruta y verdura, control de crédito de clientes, liquidación de viajes y generación de reportes.

### Funcionalidades objetivo

- Cálculo de venta del cliente
- Generación de hojas de liquidación de viajes
- Control de límite de crédito (bloqueo por fechas/plazo)
- Dashboards de información
- Generación de reportes

### Entidades principales

- **Cliente**
- **Producto** (cajas de fruta/verdura, arpías, etc.)
- **Venta**
- **Viaje**
- **HojaLiquidacion**
- **LimiteCredito**

## Stack técnico

- **TypeScript** (modo estricto) sobre Node.js nativo, sin frameworks (aún)
- `tsx` para desarrollo, `tsc` para build de producción

## Requisitos

- Node.js v20 o superior
- npm
- Archivo `.env` configurado (ver `.env.example`)

## Instalación y ejecución

```bash
npm install
cp  .env

# Desarrollo (recarga automática, corre directo el .ts)
npm run dev

# Producción (compila a dist/ y corre el JS compilado)
npm run build
npm start
```

## Estructura del proyecto

src/
├── server.ts # Arranque del servidor: cluster + graceful shutdown
├── router.ts # Enrutador manual (sin frameworks)
├── types/
│ └── venta.types.ts # Interfaces, types y enums del dominio
├── middlewares/
│ └── logger.ts # Logging de cada request
├── routes/
│ ├── ventas.routes.ts # CRUD de Venta + importación CSV
│ └── reportes.routes.ts # Exportación de reportes vía Streams
└── utils/
├── parseBody.ts # Parseo del body vía streams
└── csvTransform.ts # Transform stream: objetos → CSV

dist/ # Salida compilada


## Endpoints disponibles

| Método | Ruta                     | Descripción                              |
|--------|--------------------------|--------------------------------------------|
| GET    | `/health`                | Estado del servidor                        |
| GET    | `/ventas`                | Lista todas las ventas                     |
| POST   | `/ventas`                | Crea una nueva venta                       |
| GET    | `/ventas/:id`            | Obtiene una venta por id                   |
| PUT    | `/ventas/:id`            | Actualiza una venta                        |
| DELETE | `/ventas/:id`            | Elimina una venta                          |
| POST   | `/ventas/importar`       | Importa ventas desde un CSV (vía Streams)  |
| GET    | `/reportes/ventas/csv`   | Exporta reporte de ventas en CSV (Streams) |
| GET    | `/venta-async`           | Demo: I/O asíncrono no bloqueante          |
| GET    | `/venta-bloqueante`      | Demo: cálculo bloqueante en el hilo        |

## Rendimiento

Prueba de carga con Autocannon (50 conexiones concurrentes, 10s):

- **~16,300 req/seg** promedio
- Latencia promedio: **2.73 ms** — máxima: 35 ms

```bash
autocannon -c 50 -d 10 http://localhost:3000/ventas
```

## Estado del proyecto

Proyecto en desarrollo — en curso de la materia **Desarrollo Backend de Aplicaciones** (7.º semestre, UAS).

- [x] Semana 1 — `v1.0.0-http-core`: servidor HTTP nativo, Event Loop, variables de entorno
- [x] Semana 2 — `v1.1.0-native-routing`: enrutador manual, CRUD de ventas, códigos de estado semánticos
- [x] Semana 3 — `v1.2.0-streams-buffers-cluster`: Streams (import/export CSV), cluster multi-core, graceful shutdown, prueba de carga
- [x] Semana 4 — `v1.3.0-typescript-strict`: migración completa a TypeScript estricto, tipado del dominio

