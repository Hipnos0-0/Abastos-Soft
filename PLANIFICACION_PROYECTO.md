# Especificación Técnica y Plan de Entregas: Abastos Soft – Bodega Central de Abastos

**Proyecto Backend · Evaluación Bimodal Institucional 2026-I**
* **Asignatura:** Desarrollo Backend de Aplicaciones
* **Profesor Titular:** Dr. Herman Geovany Ayala Zúñiga
* **Institución:** Universidad Autónoma de Sinaloa · Facultad de Ingeniería Mochis
* **Repositorio Oficial:** `DesarrolloBackend-2026-402/20034474`
* **Proyecto Asignado:** **Abastos Soft – Bodega Central de Abastos**
* **Descripción del Dominio:** Backend para control mayorista de bodegas de abastos: mercancía agrícola en consignación, tarimas, liquidación a productores y crédito.


Este documento establece la planeación técnica formal de 5 semanas, organizada en **2 entregables por semana (10 entregables totales)** con fechas límite indefectibles cada **Jueves** y **Domingo**.

Cada estudiante debe integrar en su proyecto los conceptos y componentes de ingeniería backend desarrollados en los materiales del curso (Capítulos 3 al 18), cubriendo la totalidad de los requerimientos funcionales y no funcionales de su propuesta y publicando las etiquetas de versión reglamentarias (tags de Git) en GitHub antes del cierre de cada hito.

> **Integración con Moodle:** Al crear cada tag y release formal en GitHub, el sistema de autograding ejecuta las pruebas de contrato sobre los endpoints y transmite la calificación automáticamente al libro de notas de Moodle (Curso ID 730).

---

## 1. Convención Oficial de Entregas, Fechas Límite e Hitos Técnicos (con RF y RNF)

| Semana | Entregable | Fecha Límite Reglamentaria | Tag Obligatorio | Hito Técnico a Implementar (RF y RNF Asociados) | Capítulos de Referencia |
| :---: | :---: | :--- | :---: | :--- | :--- |
| Semana 1 | e1.1 | **Jueves**<br>Jueves 05 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.1.0-e1.1` | **Arquitectura limpia en TypeScript, entorno Docker, patrones creacionales y autenticación con JWT**<br>• *RF:* RF01 a RF05 (Autenticación, registro, perfil de usuarios, control de credenciales y roles de acceso RBAC)<br>• *RNF:* RNF01 (Seguridad JWT y Hashing de Contraseñas), RNF05 (Mantenibilidad y Clean Architecture) | Cap. 3, 4, 5, 10, 11, 13 |
| Semana 1 | e1.2 | **Domingo**<br>Domingo 08 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.1.0-e1.2` | **Modelado de entidades de negocio, catálogos base, índices en base de datos y cadena de middlewares**<br>• *RF:* RF06 a RF10 (Modelado relacional de entidades principales, catálogos base, integridad referencial y validación de esquemas)<br>• *RNF:* RNF03 (Integridad Referencial en Base de Datos), RNF08 (Validación Estricta de Entradas con DTOs) | Cap. 6, 12, 14 |
| Semana 2 | e2.1 | **Jueves**<br>Jueves 12 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.2.0-e2.1` | **Búsqueda avanzada, paginación de resultados, optimización de consultas y caché con Redis**<br>• *RF:* RF11 a RF14 (Búsqueda avanzada multicriterio, paginación estructurada, filtros dinámicos y caché LRU en memoria)<br>• *RNF:* RNF02 (Rendimiento de Consulta < 200ms con Índices B-Tree y Redis) | Cap. 6, 7, 14 |
| Semana 2 | e2.2 | **Domingo**<br>Domingo 15 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.2.0-e2.2` | **Transacciones atómicas ACID, control de concurrencia y suite de pruebas automatizadas**<br>• *RF:* RF15 a RF19 (Operación transaccional crítica del dominio, cálculo atómico, aislamiento de bloqueos y prevención de sobreventa)<br>• *RNF:* RNF03 (Atomicidad y Consistencia ACID con Rollback Automático), RNF04 (Disponibilidad Continua) | Cap. 6, 9, 15 |
| Semana 3 | e3.1 | **Jueves**<br>Jueves 19 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.3.0-e3.1` | **Máquina de estados de negocio, procesamiento asíncrono con colas y sistema de notificaciones**<br>• *RF:* RF20 a RF24 (Máquina de estados finitos del flujo de trabajo, transiciones reglamentadas y colas de notificaciones asíncronas)<br>• *RNF:* RNF06 (Escalabilidad Horizontal con Procesamiento en Colas BullMQ) | Cap. 8, 12, 16 |
| Semana 3 | e3.2 | **Domingo**<br>Domingo 22 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.3.0-e3.2` | **Flujo de eventos, registro de auditoría inmutable y proyección analítica CQRS**<br>• *RF:* RF25 a RF28 (Flujo de eventos de dominio, bitácora de auditoría histórica inmutable y proyección de consultas segregadas)<br>• *RNF:* RNF09 (Trazabilidad y Registro Inmutable de Operaciones Críticas) | Cap. 16, 17 |
| Semana 4 | e4.1 | **Jueves**<br>Jueves 26 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.4.0-e4.1` | **Módulo de reportes analíticos, optimización del ciclo de eventos y subprocesos Worker Threads**<br>• *RF:* RF29 a RF32 (Módulo de reportes analíticos, agregaciones estadísticas complejas y descarga intensiva de cómputo)<br>• *RNF:* RNF02 (No Bloqueo del Ciclo de Eventos mediante Subprocesos Worker Threads) | Cap. 18 |
| Semana 4 | e4.2 | **Domingo**<br>Domingo 29 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.4.0-e4.2` | **Documentación interactiva OpenAPI 3.0 / Swagger UI y Suite de Pruebas de Integración E2E**<br>• *RF:* RF01 a RF32 (Cobertura Funcional Completa) (Documentación interactiva OpenAPI 3.0 / Swagger UI y Suite de Pruebas de Integración E2E)<br>• *RNF:* RNF07 (Despliegue Contenedorizado en Docker Compose), RNF10 (Respaldo Automatizado de Base de Datos) | Cap. 9, 10, 13 |
| Semana 5 | e5.1 | **Jueves**<br>Jueves 03 de diciembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v0.5.0-e5.1` | **Auditoría ofensiva, defensa BOLA/IDOR, condiciones de carrera, validación de esquemas y rate limiting anti-fuerza bruta**<br>• *RF:* RF01 a RF32 (Auditoría Ofensiva y Resiliencia) (Auditoría ofensiva, defensa BOLA/IDOR, condiciones de carrera, validación de esquemas y rate limiting anti-fuerza bruta)<br>• *RNF:* RNF11 (Defensa BOLA/IDOR y Control RBAC), RNF12 (Resiliencia HTTP y Sanitización DTO), RNF13 (Protección Anti-Fuerza Bruta) | Cap. 5, 9, 12, 13, OWASP API Security |
| Semana 5 | e5.2 | **Domingo**<br>Domingo 06 de diciembre de 2026, 23:59 hrs Sinaloa (UTC-7) | `v1.0.0-final` | **Evaluación de rendimiento y pruebas de carga masiva con k6 (Load & Spike Testing) y versión final 1.0.0 para producción**<br>• *RF:* RF01 a RF32 (100% de Requerimientos Funcionales) (Evaluación de rendimiento y pruebas de carga masiva con k6 (Load & Spike Testing) y versión final 1.0.0 para producción)<br>• *RNF:* RNF01 a RNF18 + RNF14 (Capacidad de Carga y Concurrencia k6), RNF15 (Disponibilidad bajo Estrés) | Cap. 9, 10, 14, 18, k6 Performance Engineering |

---

## 2. Desglose Técnico de Elementos Obligatorios a Integrar (Capítulos 3 al 18)

Los siguientes componentes técnicos deben estar integrados de forma funcional en el backend de **Abastos Soft – Bodega Central de Abastos**, garantizando la cobertura de los requerimientos indicados:

### Semana 1: Cimientos de Arquitectura, Persistencia y Seguridad

#### Entregable 1.1 (`v0.1.0-e1.1`): Arquitectura Limpia, Docker y Autenticación JWT
* **Fecha Límite:** Jueves 05 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 3 (Express.js), Cap. 4 (Planeación de la Aplicación), Cap. 5 (Módulo de Usuarios y JWT), Cap. 10 (Docker Compose), Cap. 11 (Patrones Creacionales: Singleton), Cap. 13 (Principios SOLID y Arquitectura Limpia).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF01 a RF05` (Autenticación, registro, perfil de usuarios, control de credenciales y roles de acceso RBAC).
  - **Requerimientos No Funcionales:** `RNF01 (Seguridad JWT y Hashing de Contraseñas), RNF05 (Mantenibilidad y Clean Architecture)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Estructura modular en capas con TypeScript:** Separación estricta de controladores, servicios de aplicación, entidades de dominio y repositorios (inversión de dependencias).
  - **Entorno de contenedores:** Servicio de base de datos relacional PostgreSQL 16 y motor de caché Redis 7 orquestados mediante `docker-compose.yml` con volúmenes persistentes y variables de entorno (`.env`). Patrón Singleton para clientes de conexión.
  - **Módulo de usuarios y seguridad:** Registro, inicio de sesión seguro, hashing de contraseñas con `bcrypt` (factor de costo >= 10) y emisión/verificación de tokens `JWT`.
  - **Control de acceso basado en roles (RBAC):** Implementación estricta de los roles específicos del sistema:
    - **Administrador de Bodega**
    - **Cajero de Báscula**
    - **Encargado de Andén / Recibidor**
    - **Productor / Proveedor**

#### Entregable 1.2 (`v0.1.0-e1.2`): Entidades de Negocio, Catálogos e Índices B-Tree
* **Fecha Límite:** Domingo 08 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 6 (Módulos de Entidades y Relaciones), Cap. 12 (Cadena de Middlewares), Cap. 14 (Motores de Almacenamiento e Índices B-Tree).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF06 a RF10` (Modelado relacional de entidades principales, catálogos base, integridad referencial y validación de esquemas).
  - **Requerimientos No Funcionales:** `RNF03 (Integridad Referencial en Base de Datos), RNF08 (Validación Estricta de Entradas con DTOs)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Modelado de entidades primarias y catálogos:** Implementación en TypeORM o QueryBuilder con llaves primarias, foráneas e integridad referencial estricta:
    - `Productor`
    - `ProductoAgricola`
    - `EntradaConsignacion`
    - `TarimaLote`
    - `VentaMayoreo`
    - `LiquidacionProductor`
  - **Diseño de índices B-Tree:** Creación de índices compuestos B-Tree en columnas de búsqueda y ordenamiento frecuente:
    - `lotes(producto_id, productor_id)`
    - `ventas(fecha, tipo_pago)`
  - **Cadena de middlewares:** Validación estricta de esquemas de entrada (DTOs con class-validator o Zod), middleware de registro de peticiones (logger estructurado) y manejador centralizado de errores con códigos de estado HTTP estándar (200, 201, 400, 401, 403, 404, 422).

---

### Semana 2: Optimización de Consultas, Transacciones y Pruebas

#### Entregable 2.1 (`v0.2.0-e2.1`): Búsqueda Avanzada, Paginación y Caché con Redis
* **Fecha Límite:** Jueves 12 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 6 (Consultas Avanzadas), Cap. 7 (Almacenamiento en Caché de APIs con Redis), Cap. 14 (Optimización de Consultas y EXPLAIN ANALYZE).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF11 a RF14` (Búsqueda avanzada multicriterio, paginación estructurada, filtros dinámicos y caché LRU en memoria).
  - **Requerimientos No Funcionales:** `RNF02 (Rendimiento de Consulta < 200ms con Índices B-Tree y Redis)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Endpoints de búsqueda dinámica y filtros multicriterio:** /api/v1/lotes?producto=...&frescura=... y /api/v1/productores?rfc=....
  - **Paginación estructurada:** Implementación estándar de paginación (`page`, `limit`, `total`, `totalPages`).
  - **Análisis de rendimiento SQL:** Comprobación del plan de ejecución con `EXPLAIN ANALYZE` garantizando el uso de índices sobre escaneos secuenciales (`Seq Scan`).
  - **Capa de almacenamiento en caché con Redis:** Almacenamiento en memoria RAM para catálogos y consultas de lectura intensiva, con tiempo de expiración (`TTL`) e invalidación automática ante eventos de creación, actualización o eliminación.

#### Entregable 2.2 (`v0.2.0-e2.2`): Transacciones Atómicas ACID y Pruebas Automatizadas
* **Fecha Límite:** Domingo 15 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 6 (Transacciones ACID), Cap. 9 (Pruebas Automatizadas de APIs), Cap. 15 (Transacciones Avanzadas, Niveles de Aislamiento y Concurrencia).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF15 a RF19` (Operación transaccional crítica del dominio, cálculo atómico, aislamiento de bloqueos y prevención de sobreventa).
  - **Requerimientos No Funcionales:** `RNF03 (Atomicidad y Consistencia ACID con Rollback Automático), RNF04 (Disponibilidad Continua)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Operación transaccional crítica (ACID):**
    > **Liquidación atómica a productor agrícola descontando comisión de bodega, mermas de pesaje y anticipos otorgados**  
    Implementada mediante `QueryRunner` con atomicidad completa y rollback automático ante cualquier fallo.
  - **Control de concurrencia y aislamiento:** Prevención de anomalías mediante niveles de aislamiento adecuados (`READ COMMITTED` / `REPEATABLE READ`) y bloqueos según aplique (`SELECT ... FOR UPDATE`).
  - **Suite de pruebas automatizadas:** Pruebas unitarias y de integración (Jest/Supertest o Mocha/Chai) validando contratos HTTP, esquemas JSON y códigos de error (200, 201, 400, 401, 403, 404, 409, 422).

---

### Semana 3: Eventos de Negocio, Mensajería y Auditoría Inmutable

#### Entregable 3.1 (`v0.3.0-e3.1`): Máquina de Estados y Procesamiento Asíncrono con Colas
* **Fecha Límite:** Jueves 19 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 8 (Módulo de Notificaciones y BullMQ), Cap. 12 (Máquinas de Estados y Patrón Observer), Cap. 16 (Patrones de Mensajería Asíncrona).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF20 a RF24` (Máquina de estados finitos del flujo de trabajo, transiciones reglamentadas y colas de notificaciones asíncronas).
  - **Requerimientos No Funcionales:** `RNF06 (Escalabilidad Horizontal con Procesamiento en Colas BullMQ)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Máquina de estados finita:** Control estricto del ciclo de vida de **EntradaConsignacion** impidiendo transiciones inválidas:
    1. `En_Anden`
    2. `Pesada_Aprobada`
    3. `En_Venta_Bodega`
    4. `Vendida_Total`
    5. `Liquidada_Productor`
  - **Colas de procesamiento asíncrono en segundo plano:** Uso de Redis y BullMQ (o RabbitMQ) para desacoplar tareas pesadas y envío de notificaciones/alertas sin demorar la respuesta HTTP al cliente.
  - **Políticas de resiliencia:** Confirmaciones manuales (`ack` / `nack`), reintentos exponenciales y manejo de colas de mensajes fallidos (`dead letter queue`).

#### Entregable 3.2 (`v0.3.0-e3.2`): Flujo de Eventos, Registro de Auditoría y CQRS
* **Fecha Límite:** Domingo 22 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 16 (Arquitecturas Desacopladas por Eventos), Cap. 17 (Procesamiento de Flujos de Eventos y Captura de Cambios CDC).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF25 a RF28` (Flujo de eventos de dominio, bitácora de auditoría histórica inmutable y proyección de consultas segregadas).
  - **Requerimientos No Funcionales:** `RNF09 (Trazabilidad y Registro Inmutable de Operaciones Críticas)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Registro inmutable de auditoría (Audit Log):** Almacenamiento de trazas de operaciones críticas: usuario responsable, dirección IP, marca de tiempo (`timestamp`), entidad afectada y estado previo/posterior.
  - **Segregación de consultas y comandos (Patrón CQRS básico):** Separación de modelos optimizados para escritura transaccional y modelos proyectados para lecturas ultrarrápidas.

---

### Semana 4: Módulo de Reportes, Cómputo Paralelo y Versión Final 1.0.0

#### Entregable 4.1 (`v0.4.0-e4.1`): Módulo de Reportes Analíticos y Worker Threads
* **Fecha Límite:** Jueves 26 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 18 (Optimización del Ciclo de Eventos, Worker Threads y Procesos Hijo).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF29 a RF32` (Módulo de reportes analíticos, agregaciones estadísticas complejas y descarga intensiva de cómputo).
  - **Requerimientos No Funcionales:** `RNF02 (No Bloqueo del Ciclo de Eventos mediante Subprocesos Worker Threads)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Módulo de reportes analíticos:**
    > **Módulo de reportes de volumen de toneladas recibidas vs vendidas, comisión neta de bodega y margen de merma por perecedero**
  - **Cómputo paralelo con `worker_threads` (`workerpool`):** Delegación de agregaciones estadísticas complejas, cálculos analíticos y consolidación de datos a hilos trabajadores independientes para **no bloquear el ciclo de eventos principal (Event Loop)** de Node.js.
  - **Endpoints de reportes:** Rutas dedicadas protegidas para la consulta y exportación de reportes ejecutivos.

#### Entregable 4.2 (`v0.4.0-e4.2`): Documentación OpenAPI/Swagger y Pruebas E2E
* **Fecha Límite:** Domingo 29 de noviembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 9 (Cobertura Total de Pruebas), Cap. 10 (Despliegue en Producción), Cap. 13 (Verificación de Clean Architecture).
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF01 a RF32 (Cobertura Funcional Completa)` (Documentación interactiva OpenAPI 3.0 / Swagger UI y Suite de Pruebas de Integración E2E).
  - **Requerimientos No Funcionales:** `RNF07 (Despliegue Contenedorizado en Docker Compose), RNF10 (Respaldo Automatizado de Base de Datos)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Documentación OpenAPI 3.0 / Swagger UI:** Interfaz interactiva en `/api/docs` con esquemas de petición, respuesta y autenticación Bearer JWT.
  - **Verificación de pruebas de humo integradas:** Ejecución exitosa de `node scripts/smoke_test.js --deliverable=e4.2` previo a la liberación del hito.
  - **Etiqueta reglamentaria:** Tag `v0.4.0-e4.2` publicado en GitHub con notas de versión.

---

### Semana 5: Ciberseguridad Ofensiva, Resiliencia y Pruebas de Carga Masiva con k6

#### Entregable 5.1 (`v0.5.0-e5.1`): Auditoría Ofensiva, BOLA/IDOR, Concurrencia y Rate Limiting
* **Fecha Límite:** Jueves 03 de diciembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 5 (Seguridad en APIs), Cap. 9 (Pruebas de Resiliencia), Cap. 12 (Middlewares de Seguridad), Cap. 13 (Validación Estricta de Esquemas), OWASP API Security Top 10.
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF01 a RF32 (Auditoría Ofensiva y Resiliencia)` (Auditoría ofensiva, defensa BOLA/IDOR, condiciones de carrera, validación de esquemas y rate limiting anti-fuerza bruta).
  - **Requerimientos No Funcionales:** `RNF11 (Defensa BOLA/IDOR y Control RBAC), RNF12 (Resiliencia HTTP y Sanitización DTO), RNF13 (Protección Anti-Fuerza Bruta)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Defensa estricta contra BOLA / IDOR (Broken Object Level Authorization):** Validación criptográfica y lógica para impedir que usuarios legítimos accedan o modifiquen recursos de otros usuarios manipulando IDs en URLs o cuerpos de petición.
  - **Prevención de condiciones de carrera (Race Conditions):** Protección atómica ante doble petición concurrente en milisegundos idénticos para transacciones críticas de stock/saldo (`SELECT ... FOR UPDATE` o bloqueo optimista).
  - **Mitigación de ataques de fuerza bruta en autenticación:** Implementación de Rate Limiting con bloqueo temporal y código HTTP `429 Too Many Requests` con cabecera `Retry-After` tras 5 intentos fallidos consecutivos en `/api/v1/auth/login`.
  - **Validación robusta de esquemas y rechazo de asignación masiva:** Rechazo limpio (`400 Bad Request` / `422 Unprocessable Entity`) ante campos obligatorios omitidos, tipos incompatibles o parámetros desconocidos inyectados.
  - **Seguridad en tokens JWT:** Rechazo de tokens con firma alterada, expirados o con algoritmo `"none"`, así como revocación efectiva en lista negra (Redis) tras logout.
  - **Cabeceras seguras OWASP y límite de carga:** Cabeceras `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, ocultamiento de `X-Powered-By` y límite de tamaño de payload (`413 Payload Too Large`).

#### Entregable 5.2 (`v1.0.0-final`): Evaluación de Rendimiento con k6 y Versión Final 1.0.0
* **Fecha Límite:** Domingo 06 de diciembre de 2026, 23:59 hrs Sinaloa (UTC-7).
* **Capítulos de Referencia:** Cap. 9 (Cobertura Total de Pruebas), Cap. 10 (Despliegue en Producción), Cap. 14 (Optimización de Base de Datos), Cap. 18 (Worker Threads y Asincronía), k6 Performance Testing.
* **Requerimientos Cubiertos:**
  - **Requerimientos Funcionales:** `RF01 a RF32 (100% de Requerimientos Funcionales)` (Evaluación de rendimiento y pruebas de carga masiva con k6 (Load & Spike Testing) y versión final 1.0.0 para producción).
  - **Requerimientos No Funcionales:** `RNF01 a RNF18 + RNF14 (Capacidad de Carga y Concurrencia k6), RNF15 (Disponibilidad bajo Estrés)`.
* **Elementos Específicos a Integrar en Abastos Soft – Bodega Central de Abastos:**
  - **Evaluación de carga con k6 (`scripts/k6_load_test.js`):** Escenarios de carga sostenida (100 usuarios virtuales concurrentes VUs) con umbrales estrictos de rendimiento:
    * 95% de peticiones resueltas en menos de 200ms (`http_req_duration: p(95)<200`).
    * Tasa de error inferior al 1% (`http_req_failed: rate<0.01`).
  - **Prueba de pico súbito (Spike Testing):** Disparo de 250 VUs en 5 segundos verificando la estabilidad del pool de conexiones de PostgreSQL y la tasa de aciertos de Redis (*Cache Hit Ratio*).
  - **Entrega oficial versión 1.0.0 final:** Release formal `v1.0.0-final` publicado en GitHub con notas de versión completas, suite completa de pruebas de humo (`smoke_test.js`), pruebas de seguridad (`security_robustness_test.js`) y reporte de k6 (`k6_load_test.js`).

---

## 3. Matriz de Trazabilidad Integral de Requerimientos (100% de Cobertura)

Esta matriz certifica que la totalidad de los requerimientos funcionales y no funcionales especificados para **Abastos Soft – Bodega Central de Abastos** están debidamente vinculados a un entregable y mecanismo de verificación automatizado:

| Código Requerimiento | Clasificación | Alcance en el Dominio de Abastos Soft – Bodega Central de Abastos | Entregable Asignado | Tag Oficial | Mecanismo de Validación |
| :---: | :---: | :--- | :---: | :---: | :--- |
| **RF01 a RF05** | Funcional | Autenticación, registro, perfil de usuarios, control de credenciales y roles de acceso RBAC | e1.1 (Semana 1) | `v0.1.0-e1.1` | Pruebas de autenticación y endpoints RBAC (`/api/v1/auth`) |
| **RF06 a RF10** | Funcional | Modelado relacional de entidades principales, catálogos base, integridad referencial y validación de esquemas | e1.2 (Semana 1) | `v0.1.0-e1.2` | Validación de esquemas DTO y consultas a catálogos base |
| **RF11 a RF14** | Funcional | Búsqueda avanzada multicriterio, paginación estructurada, filtros dinámicos y caché LRU en memoria | e2.1 (Semana 2) | `v0.2.0-e2.1` | Pruebas de carga con caché Redis y planes `EXPLAIN ANALYZE` |
| **RF15 a RF19** | Funcional | Operación transaccional crítica del dominio, cálculo atómico, aislamiento de bloqueos y prevención de sobreventa | e2.2 (Semana 2) | `v0.2.0-e2.2` | Pruebas de concurrencia y atomicidad ACID con rollback |
| **RF20 a RF24** | Funcional | Máquina de estados finitos del flujo de trabajo, transiciones reglamentadas y colas de notificaciones asíncronas | e3.1 (Semana 3) | `v0.3.0-e3.1` | Validación de transiciones de estado y consumo en cola BullMQ |
| **RF25 a RF28** | Funcional | Flujo de eventos de dominio, bitácora de auditoría histórica inmutable y proyección de consultas segregadas | e3.2 (Semana 3) | `v0.3.0-e3.2` | Auditoría inmutable de eventos y consistencia en lectura CQRS |
| **RF29 a RF32** | Funcional | Módulo de reportes analíticos, agregaciones estadísticas complejas y descarga intensiva de cómputo | e4.1 (Semana 4) | `v0.4.0-e4.1` | Pruebas de no bloqueo del ciclo de eventos con Worker Threads |
| **RF01 a RF32 (Cobertura Funcional Completa)** | Funcional | Documentación interactiva OpenAPI 3.0 / Swagger UI y Suite de Pruebas de Integración E2E | e4.2 (Semana 4) | `v0.4.0-e4.2` | Pruebas E2E completas y especificación interactiva Swagger UI |
| **RF01 a RF32 (Auditoría Ofensiva y Resiliencia)** | Funcional | Auditoría ofensiva, defensa BOLA/IDOR, condiciones de carrera, validación de esquemas y rate limiting anti-fuerza bruta | e5.1 (Semana 5) | `v0.5.0-e5.1` | Suite de seguridad ofensiva (`security_robustness_test.js`) |
| **RF01 a RF32 (100% de Requerimientos Funcionales)** | Funcional | Cobertura integral y rendimiento bajo tráfico masivo | e5.2 (Semana 5) | `v1.0.0-final` | Evaluación de carga con k6 (`k6_load_test.js`) y release final |
| **RNF01, RNF05** | No Funcional | Seguridad de credenciales, cifrado Bcrypt y Clean Architecture | e1.1 / e4.2 | `v0.1.0-e1.1` | Inspección estática de código y análisis de dependencias |
| **RNF03, RNF08** | No Funcional | Integridad referencial y validación estricta de payloads JSON | e1.2 / e2.2 | `v0.1.0-e1.2` | Pruebas de contrato con datos inválidos (código 400 y 422) |
| **RNF02, RNF06** | No Funcional | Rendimiento óptimo (<200ms) y escalabilidad asíncrona | e2.1 / e4.1 | `v0.2.0-e2.1` | Métricas de latencia con Redis y Workers paralelos |
| **RNF04, RNF09** | No Funcional | Disponibilidad continua, trazabilidad e inmutabilidad de logs | e2.2 / e3.2 | `v0.3.0-e3.2` | Verificación de bitácora histórica y persistencia en fallos |
| **RNF07, RNF10** | No Funcional | Despliegue reproducible en Docker y respaldo de base de datos | e1.1 / e4.2 | `v0.4.0-e4.2` | Despliegue en contenedor Docker y pruebas E2E integradas |
| **RNF11, RNF12, RNF13** | No Funcional | Ciberseguridad ofensiva, defensa BOLA/IDOR, Rate Limiting y OWASP | e5.1 (Semana 5) | `v0.5.0-e5.1` | Pruebas de inyección, manipulación de IDs y bloqueo 429 |
| **RNF14, RNF15** | No Funcional | Rendimiento sostenido y resiliencia bajo picos súbitos con k6 | e5.2 (Semana 5) | `v1.0.0-final` | Prueba de carga k6 (100 VUs p95<200ms y spike 250 VUs) |

---

## 4. Contratos de API REST Principales de Abastos Soft – Bodega Central de Abastos

* `POST /api/v1/auth/login (200, 401)`
* `POST /api/v1/entradas (201, 400, 422)`
* `POST /api/v1/ventas-mayoreo (201, 409)`
* `POST /api/v1/liquidaciones (201, 400)`
* `GET /api/v1/reportes/balance-bodega (200, 403)`

---

## 5. Política de Evaluación, Fechas de Vencimiento y Régimen de Penalizaciones

### 5.1 Calendario Oficial de Fechas Límite (Jueves y Domingos)
Las entregas se cierran indefectiblemente los días **Jueves** (Entregable .1) y **Domingos** (Entregable .2) a las **23:59:59 hrs (Hora Central de México / UTC-6)**:
- **Semana 1:** Jueves 05 de noviembre de 2026 (`v0.1.0-e1.1`) y Domingo 08 de noviembre de 2026 (`v0.1.0-e1.2`).
- **Semana 2:** Jueves 12 de noviembre de 2026 (`v0.2.0-e2.1`) y Domingo 15 de noviembre de 2026 (`v0.2.0-e2.2`).
- **Semana 3:** Jueves 19 de noviembre de 2026 (`v0.3.0-e3.1`) y Domingo 22 de noviembre de 2026 (`v0.3.0-e3.2`).
- **Semana 4:** Jueves 26 de noviembre de 2026 (`v0.4.0-e4.1`) y Domingo 29 de noviembre de 2026 (`v0.4.0-e4.2`).
- **Semana 5:** Jueves 03 de diciembre de 2026 (`v0.5.0-e5.1`) y Domingo 06 de diciembre de 2026 (`v1.0.0-final`).

### 5.2 Ponderación de Evaluación Automatizada

| Rubro de Evaluación | Peso | Mecanismo de Verificación |
| :--- | :---: | :--- |
| **Cumplimiento de Contratos HTTP y Esquemas** | 35% | Verificación de rutas, métodos, payloads JSON, validaciones de entrada y códigos de estado (200, 201, 400, 401, 403, 404, 409, 422). |
| **Seguridad, Autenticación y Roles** | 25% | Protección de rutas, validación de tokens JWT y control de acceso basado en roles (Administrador de Bodega, Cajero de Báscula, Encargado de Andén / Recibidor, Productor / Proveedor). |
| **Persistencia, Integridad y Transacciones** | 20% | Relaciones foráneas, índices B-Tree, atomicidad en transacciones críticas ACID y prevención de inconsistencias. |
| **Releases de GitHub y Control de Versiones** | 20% | Existencia del tag reglamentario exacto y notas de versión (changelog) en GitHub Releases. |

### 5.3 Régimen de Penalización por Entrega Tardía (Extemporánea)
La fecha y hora oficial de entrega se determina mediante el timestamp criptográfico del tag publicado en GitHub:
1. **Retraso de 1 minuto a 24 horas:** Penalización de **-15 puntos** sobre la nota final del entregable.
2. **Retraso de 24 horas y 1 minuto a 48 horas:** Penalización de **-30 puntos** sobre la nota final del entregable.
3. **Posterior a 48 horas de retraso:** **Sin derecho a evaluación (calificación 0 / 100)**. El entregable se registra como no presentado.

### 5.4 Régimen de Reentrega por Fallas (Segunda Oportunidad con sufijo `-rev`)
Si la calificación obtenida en la revisión automatizada es inferior a **80 puntos** o el entregable reprueba pruebas de contrato o humo:
1. El estudiante dispone de una ventana improrrogable de **48 horas** a partir del informe emitido en Moodle para corregir las observaciones técnicas.
2. Deberá publicar una etiqueta reglamentaria con el sufijo oficial (ejemplo: `v0.1.1-e1.1-rev`).
3. **Tope de calificación:** La calificación máxima alcanzable en una segunda oportunidad por corrección de fallas es de **85 puntos** (deducción fija de 15 puntos por reproceso técnico respecto a quienes acreditaron en tiempo y forma a la primera oportunidad).

---

## 6. Rúbrica y Criterios Docentes para la Evaluación Continua

Para la acreditación de cada entrega, el equipo docente y los evaluadores automáticos verificarán los siguientes 5 pilares de ingeniería:

1. **Arquitectura y Estructura en Capas (20%):** Separación limpia entre controladores, casos de uso, entidades de dominio y repositorios de infraestructura. Prohibido mezclar lógica SQL en controladores. Tipado estricto en TypeScript sin uso de `any`.
2. **Seguridad y Control de Acceso RBAC (20%):** Implementación rigurosa de JWT con expiración estricta y rotación de tokens. Middleware de autenticación y autorización que valide el rol del usuario antes de ejecutar la lógica de negocio. Contraseñas protegidas mediante `bcrypt`.
3. **Persistencia e Integridad Transaccional ACID (20%):** Integridad referencial en PostgreSQL, índices B-Tree compuestos que eviten lecturas secuenciales completas (`Seq Scan`), transacciones atómicas con `QueryRunner` para operaciones críticas de múltiples tablas y control de concurrencia.
4. **Rendimiento, Optimización del Ciclo de Eventos y Asincronía (20%):** Uso de Redis para caché de catálogos e invalidación ante escrituras. Descarga de cómputos analíticos pesados a **subprocesos Worker Threads** para garantizar que el **ciclo de eventos (Event Loop)** de Node.js nunca se bloquee. Procesamiento de colas en segundo plano con BullMQ.
5. **Calidad de Pruebas, Documentación OpenAPI y Disciplina Git (20%):** Pruebas automatizadas de integración y unitarias que validen códigos de éxito y casos de error. Documentación interactiva Swagger UI en `/api/docs`. Commits atómicos con formato convencional y releases formales con notas de versión.
