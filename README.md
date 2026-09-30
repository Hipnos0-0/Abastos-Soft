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

- **Cliente** — con lógica de crédito (límite + plazo renovable)
- **Producto** (cajas de fruta/verdura, arpías, etc.)
- **Venta**
- **Viaje**
- **HojaLiquidacion**
- **LimiteCredito**

## Stack técnico

- **TypeScript** (modo estricto) sobre Node.js nativo, sin frameworks (aún)
- **Clean Architecture**: dominio (entidades ricas + Value Objects) separado de infraestructura y HTTP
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

El servidor arranca en `http://localhost:3000` en modo **cluster**, levantando un worker por cada núcleo de CPU disponible, con reinicio automático de workers caídos y apagado ordenado (graceful shutdown) ante `SIGINT`/`SIGTERM`.

## Arquitectura

src/
├── domain/ # Reglas de negocio puras
│ ├── entities/
│ │ ├── Venta.ts # Entidad rica: calcula su propio total
│ │ └── Cliente.ts # Entidad rica: decide si puede comprar (crédito + plazo)
│ ├── value-objects/
│ │ ├── Dinero.ts # Monto inmutable, se autovalida
│ │ └── PeriodoCredito.ts # Plazo de pago renovable
│ └── repositories/
│ ├── IVentaRepository.ts # Contrato, sin implementación
│ └── IClienteRepository.ts
├── application/
│ └── use-cases/ # Orquestan el dominio
│ ├── CrearVenta.ts # Valida crédito del cliente antes de vender
│ ├── ListarVentas.ts
│ ├── ActualizarVenta.ts
│ ├── EliminarVenta.ts
│ └── RegistrarCliente.ts
├── infrastructure/
│ └── repositories/ # Única capa que sabe que los datos viven en memoria (por ahora)
│ ├── VentaRepositoryMemoria.ts
│ └── ClienteRepositoryMemoria.ts
├── composition.ts # Composition Root: conecta dominio + infraestructura
├── server.ts # Arranque del servidor: cluster + graceful shutdown
├── router.ts # Enrutador manual (sin frameworks)
├── middlewares/
│ └── logger.ts
├── routes/
│ ├── ventas.routes.ts
│ ├── clientes.routes.ts
│ └── reportes.routes.ts
└── utils/
├── parseBody.ts
└── csvTransform.ts

## Endpoints disponibles

| Método | Ruta                       | Descripción                                         |
|--------|----------------------------|-------------------------------------------------------|
| GET    | `/health`                  | Estado del servidor                                    |
| GET    | `/ventas`                  | Lista todas las ventas                                 |
| POST   | `/ventas`                  | Crea una venta (valida crédito del cliente)             |
| GET    | `/ventas/:id`               | Obtiene una venta por id                                |
| PUT    | `/ventas/:id`               | Actualiza una venta                                     |
| DELETE | `/ventas/:id`               | Elimina una venta                                       |
| POST   | `/ventas/importar`          | Importa ventas desde un CSV (vía Streams)               |
| POST   | `/clientes`                 | Registra un cliente con su límite de crédito y plazo     |
| GET    | `/clientes/:id`              | Consulta el estado de crédito de un cliente              |
| POST   | `/clientes/:id/liquidar`     | Liquida el saldo del cliente y renueva su plazo           |
| GET    | `/reportes/ventas/csv`      | Exporta reporte de ventas en CSV (Streams)               |
| GET    | `/venta-async`              | Demo: I/O asíncrono no bloqueante                        |
| GET    | `/venta-bloqueante`         | Demo: cálculo bloqueante en el hilo                      |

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
- [x] Semana 5 — `v1.4.0-clean-arch-domain`: Clean Architecture — entidades ricas, Value Objects, repositorios, casos de uso, bloqueo de crédito por plazo
