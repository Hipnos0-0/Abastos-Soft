# PMS Backend

API REST de un Sistema de Gestión de Proyectos (PMS) construida con Node.js, Express 5, TypeScript, TypeORM y PostgreSQL. Desarrollada como proyecto práctico que sigue, capítulo por capítulo, el libro de backend en `her/`.

## Funcionalidades

- **Usuarios y roles** con autenticación JWT y permisos por rol (RBAC).
- **Proyectos y tareas** con paginación, filtros, máquina de estados (No iniciada, En progreso, Completada), historial y deshacer.
- **Comentarios y adjuntos** con validación de contenido real (magic bytes) y cifrado AES-256-GCM opcional.
- **Notificaciones por correo** mediante BullMQ y Redis, con cola de mensajes muertos.
- **Reportes** del proyecto en JSON y CSV, pronóstico Monte Carlo y métricas CQRS.
- **Concurrencia**: transacciones SERIALIZABLE con reintentos, bloqueos de fila y límite de tareas activas por proyecto.
- **Eventos**: captura de cambios (CDC) con triggers de PostgreSQL, Event Store de solo anexar y registro de actividad en LevelDB.
- **Mensajería opcional** con RabbitMQ (exchange topic, consumidores de notificaciones y auditoría).
- **Worker threads** para cálculos pesados sin bloquear el event loop.

## Requisitos

| Componente | Versión | Obligatorio |
|---|---|---|
| Node.js | 20.19 o superior (probado con 22 y 24) | Sí |
| PostgreSQL | 16 o 17 | Sí |
| Redis | 8 (incluye RedisJSON) | Recomendado (caché, cola de correos, rate limit) |
| RabbitMQ | 4 | No, solo para el bus de eventos |
| Docker | Para levantar Redis y RabbitMQ localmente | No |

## Instalación

```bash
npm install
cp .env.example .env
```

1. Crea la base de datos en PostgreSQL (`pms_db`). TypeORM crea las tablas al conectar; no crea la base.
2. Ajusta `server_config.json` con el host, puerto, usuario, contraseña y nombre de la base (o usa las variables `DB_*` del `.env`).
3. Completa `.env` (ver la sección siguiente). `JWT_SECRET` es obligatorio: el API no arranca sin él.
4. Crea el rol y el usuario administrador por defecto, una sola vez:

```bash
npx ts-node src/main.ts --init
```

Crea el rol `SuperAdmin` con todos los permisos y el usuario `superadmin@pms.com` con contraseña `Admin123!`. Cámbiala después de la primera sesión.

## Configuración (`.env`)

Todas las variables están listadas en `.env.example`. Las principales:

| Variable | Para qué sirve |
|---|---|
| `JWT_SECRET` | Firma de tokens. Obligatoria; usa un valor largo y aleatorio. |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Conexión a PostgreSQL (sobrescriben `server_config.json`). |
| `REDIS_URL` | Redis, por defecto `redis://127.0.0.1:6379`. |
| `SMTP_*` | Correo. Sin `SMTP_HOST` se usa una cuenta de prueba de Ethereal. Con Gmail, `SMTP_PASS` es una contraseña de aplicación. |
| `QUEUE_BOARD_USER`, `QUEUE_BOARD_PASSWORD` | Panel de colas en `/admin/queues`. Solo se monta si ambas están definidas. |
| `STORAGE_PROVIDER`, `LOCAL_UPLOAD_DIR`, `STORAGE_ENCRYPTION_KEY` | Adjuntos. `STORAGE_ENCRYPTION_KEY` (32 bytes en base64 o hex) cifra los archivos; si se pierde, esos archivos no se pueden leer. |
| `WEB_CONCURRENCY` | Número de procesos del API (por defecto, núcleos del equipo). |
| `RABBITMQ_URL` | Activa el bus de eventos. Sin esta variable, todo funciona por la vía directa. |
| `MAX_ACTIVE_TASKS_PER_PROJECT` | Tareas en progreso por proyecto (5 por defecto). |

El archivo `.env` contiene secretos y está en `.gitignore`. Comparte solo `.env.example`.

## Ejecución

| Comando | Descripción |
|---|---|
| `npm run dev` | Levanta el API, el worker de correos, el de actividad y el de eventos. |
| `npx ts-node src/main.ts` | Solo el API. |
| `npm run worker` | Worker de correos (sin él, los correos encolados nunca salen). |
| `npm run worker:activity` | Worker de registro de actividad (dueño de LevelDB). |
| `npm run worker:events` | Consumidores de RabbitMQ. No hace nada si `RABBITMQ_URL` no está definida. |

Al arrancar, el API crea las tablas, instala los triggers de captura de cambios y expone `GET /ping`.

## Pruebas

```bash
npm test                 # suite completa con Mocha
npm run test:coverage    # con cobertura (nyc, reporte en coverage/)
npm run test:api         # colección de Postman con newman (requiere el API corriendo)
npx tsc --noEmit         # verificación de tipos
```

Las pruebas usan la base `pms_db_test`, que debe existir, y nunca la de desarrollo: `tests/setup.ts` lo impide. Las pruebas que necesitan Redis o RabbitMQ se saltan solas si no están disponibles.

Para probar a mano la API, abre `pruebas.http` con la extensión REST Client de VS Code.

## Documentación de la API

Los endpoints principales. Todos (salvo login, recuperación de contraseña y `/ping`) requieren `Authorization: Bearer <token>`.

| Método y ruta | Permiso | Descripción |
|---|---|---|
| `POST /api/users/login` | Público | Devuelve `accessToken` y `refreshToken`. |
| `GET /api/users`, `POST /api/users`, `PUT /api/users/:id`, `DELETE /api/users/:id` | Por rol | Usuarios. |
| `POST /api/users/change-password` | Cualquier token válido | Cambia la contraseña propia (requiere la actual). |
| `POST /api/users/forgot-password`, `POST /api/users/reset-password` | Público | Recuperación de contraseña por correo. |
| `GET/POST/PUT/DELETE /api/roles` | Por rol | Roles y permisos. |
| `GET/POST /api/projects`, `GET/PUT/DELETE /api/projects/:id` | Por rol | Proyectos. |
| `POST /api/projects/transaccion-atomica` | Por rol | Proyecto con tarea inicial en una transacción. |
| `POST /api/projects/:id/active-tasks` | `add_task` | Tarea en progreso con límite de concurrencia (SERIALIZABLE). |
| `GET /api/projects/:id/report?format=json\|csv` | `get_details_project` | Reporte del proyecto. |
| `GET /api/projects/:id/metrics` | `get_details_project` | Métricas CQRS, con `asOf` y ventanas de tiempo. |
| `GET /api/projects/:id/forecast` | `get_details_project` | Pronóstico Monte Carlo en worker threads. |
| `GET/POST /api/tasks`, `GET/PUT/DELETE /api/tasks/:id` | Por rol | Tareas. |
| `GET /api/tasks/:id/history`, `POST /api/tasks/:id/undo` | Por rol | Historial y deshacer. |
| `GET /api/tasks/:id/activity` | `get_details_task` | Registro de actividad (LevelDB). |
| `GET /api/tasks/:id/events` | `get_details_task` | Flujo de eventos y estado reconstruido. |
| `GET/POST /api/tasks/:id/attachments`, `GET/DELETE /api/tasks/:id/attachments/:fileId` | Por rol | Adjuntos. |
| `GET/POST /api/comments`, `PUT/DELETE /api/comments/:id` | Por rol | Comentarios. |

Las respuestas tienen la forma `{ statusCode, status, data?, message?, errors?, meta? }`. Las listas paginan con `?page=&limit=` (máximo 100).

## Arquitectura

```
src/
├── components/   módulos por dominio: rutas → controlador → servicio → entidad
├── domain/       reglas de negocio puras (Task, máquina de estados, errores)
├── use_cases/    casos de uso (crear tarea)
├── adapters/     implementaciones de los puertos (TypeORM, notificaciones, HTTP)
├── infrastructure/ composición de dependencias
├── commands/     comandos con historial y deshacer
├── engines/      motores de almacenamiento (log append-only, LevelDB)
├── events/       CDC, Event Store, proyecciones
├── messaging/    RabbitMQ (publicación y consumidores)
├── analytics/    pronóstico Monte Carlo
├── notifications/ estrategias de destinatarios
├── reports/      generadores de reportes (Template Method)
├── workers/      procesos de fondo
└── utils/        utilidades compartidas
```

`CLAUDE.md` describe cada decisión de diseño y las convenciones del proyecto con más detalle.

## Despliegue

El despliegue se hace en una instancia AWS EC2 (Ubuntu) con pm2:

1. `bash mkpackage.sh` compila, ofusca y genera `binaries/pms_be_<versión>.tgz` (sin `.env`, pruebas ni código TypeScript).
2. `SERVER_IP=<ip> KEY_PATH=<clave.pem> SSH_PORT=443 bash deploy.sh` copia el paquete, instala dependencias de producción y reinicia los procesos con `ecosystem.config.js`.
3. El servidor necesita su propio `.env` con al menos `DB_*`, `JWT_SECRET`, `REDIS_URL`, las variables `SMTP_*` y `STORAGE_ENCRYPTION_KEY`.

Procesos de pm2: `pms-api`, `pms-worker`, `pms-events` (se detiene solo si no hay RabbitMQ) y `pms-activity`.

El grupo de seguridad de la instancia debe permitir el SSH (puerto 443 en este proyecto) y el puerto 3000 de la API, solo desde la IP desde la que se prueba.

## Licencia

Licencia ISC, según `package.json`.
