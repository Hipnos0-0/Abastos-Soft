# Abastos Soft: Requisitos del sistema

Sistema para una bodega de la Central de Abastos de Iztapalapa (CDMX) que recibe mercancía de productores (parte en consignación) y la vende a clientes de contado o a cuenta abierta.

Estado del documento: borrador. Lo marcado como **[PENDIENTE]** aún no está definido.

---

## 1. Contexto del negocio

- En un mismo día pueden llegar varios trailers con varios productos (tomate rojo, tomatillo, cebolla).
- Algunos productores envían su mercancía a **consignación**: la bodega vende y luego les liquida lo vendido.
- Los productos pueden tener variantes (por ejemplo, cebolla grande y cebolla mediana).
- La cebolla se vende en **arpías** (envase). La arpía se cobra solo cuando el cliente lleva pocas.
- La mayoría de los clientes paga al momento. Algunos se llevan la mercancía y pagan después (**cuenta abierta**).

### Flujo de una venta

1. El cliente llega con un **vendedor** y pide mercancía (por ejemplo, 10 arpías de cebolla grande).
2. El vendedor negocia y fija el precio. Entrega al cliente un **papel escrito a mano** con los kg y el precio. Ese papel queda fuera del sistema.
3. El cliente entrega el papel a la **cajera**, que registra la venta en el sistema.
4. El sistema genera el **ticket** para el cliente.

---

## 2. Actores y roles

| Actor | Tiene cuenta | Descripción |
|---|---|---|
| Dueño | Sí | Puede hacer todo en el sistema. |
| Cajera | Sí | Registra ventas y consulta las cuentas de clientes y productores. Los permisos exactos se precisarán después. |
| Suplente de caja | Sí | Mismos permisos que la cajera, con otro nombre de rol, para que un trabajador sustituya temporalmente. Permite distinguir quién hizo cada cosa. |
| Vendedor | No | Negocia el precio con el cliente. No se registra en el sistema ni se reporta. |

Cada persona usa su propia cuenta. El rol define los permisos.

---

## 3. Requisitos funcionales

### 3.1 Ventas y tickets

- **RF-01.** El sistema debe permitir registrar una venta con uno o varios renglones. Cada renglón lleva producto, variante, kg y precio cobrado.
- **RF-02.** El precio de cada renglón lo captura la cajera. Es el precio que dio el vendedor y debe poder escribirse libremente.
- **RF-03.** El sistema debe guardar en cada renglón el **precio efectivamente cobrado**, sin depender de la lista de precios vigente. Cambiar precios después no debe alterar ventas ya registradas.
- **RF-04.** El sistema debe calcular el subtotal de cada renglón y el total de la venta.
- **RF-05.** La venta debe registrarse como **de contado** o **a cuenta** del cliente.
- **RF-05a.** Una venta **de contado no requiere cliente registrado**: se registra como venta de mostrador, con un nombre opcional. Una venta **a cuenta exige un cliente registrado**.
- **RF-06.** El sistema debe generar un **ticket** con: folio, fecha, cliente (si lo hay), renglones (producto, variante, kg, precio, subtotal), total, forma de pago y usuario que registró la venta.
- **RF-07.** El ticket del cliente muestra kg, precio cobrado y total de la cuenta. No muestra las arpías.

### 3.2 Precios

- **RF-08.** La cajera debe poder definir los **precios sugeridos del día** por producto y variante.
- **RF-09.** Al registrar un renglón, el sistema puede prellenar el precio sugerido del día. Usarlo es **opcional** y la cajera puede escribir otro.
- **RF-10.** *(Propuesta, por confirmar)* Si el precio cobrado se aleja de forma notable del sugerido, el renglón se marca en la bitácora para revisión del dueño.

### 3.3 Arpías

- **RF-11.** El dueño debe poder definir el **precio de la arpía** desde un apartado propio. La cajera no puede modificarlo.
- **RF-12.** El sistema debe cobrar la arpía siempre al precio definido por el dueño, mientras él no lo cambie.
- **RF-13.** La arpía **no se cobra cuando el cliente lleva 5 o más**.
- **RF-14.** El sistema debe registrar cuántas arpías lleva cada renglón de cebolla y cuántas se cobraron.
- **RF-15.** Los reportes del dueño deben mostrar cuántas arpías se cobraron.

### 3.4 Clientes y crédito

- **RF-16.** El sistema debe permitir registrar clientes y consultar su cuenta. Solo se registran los clientes a los que se les da crédito (clientes frecuentes con cuenta abierta); los clientes de contado no se registran.
- **RF-17.** Un cliente con cuenta abierta tiene un **límite de crédito** y un **plazo de pago**.
- **RF-18.** El sistema debe **bloquear** las ventas a cuenta si el cliente excede su límite de crédito.
- **RF-19.** El sistema debe **bloquear** las ventas a cuenta si el plazo de pago del cliente está vencido.
- **RF-20.** El sistema debe permitir liquidar la cuenta de un cliente, lo que reinicia su saldo y renueva su plazo.
- **RF-21.** **[PENDIENTE]** Abonos parciales y estado de cuenta detallado.

### 3.5 Productores, viajes y liquidación

- **RF-22.** El sistema debe permitir registrar productores y los viajes (trailers) con su mercancía.
- **RF-23.** El sistema debe generar la **hoja de liquidación** de un viaje al cerrarlo, con lo vendido de esa mercancía.
- **RF-24.** La cajera debe poder consultar las cuentas de los productores.
- **RF-25.** **[PENDIENTE]** Si cada venta sale de un viaje elegido por la cajera o se descuenta del más antiguo.
- **RF-26.** **[PENDIENTE]** Qué conceptos se descuentan al productor en la liquidación (comisión, flete, maniobras, mermas).

### 3.6 Reportes y dashboards

- **RF-27.** El sistema debe generar reportes de ventas por día, producto y cliente, y de cartera vencida y liquidaciones. Los reportes deben poder exportarse a CSV.
- **RF-28.** El dueño debe contar con dashboards: ventas del día, productos más vendidos, clientes próximos a vencer y cartera total.

### 3.7 Usuarios, permisos y bitácora

- **RF-29.** El sistema debe autenticar usuarios y aplicar permisos según su rol (dueño, cajera, suplente).
- **RF-30.** El dueño debe poder hacer todo, incluida la gestión de usuarios y de precios de arpía.
- **RF-31.** El sistema debe llevar una **bitácora de todos los movimientos** (ventas, cuentas, cambios y modificaciones) con usuario, rol, fecha y hora, acción, y valor anterior y nuevo.
- **RF-32.** La bitácora debe ser de **solo lectura** y consultable por el dueño, para identificar quién hizo cada cambio o error.

---

## 4. Reglas de negocio

- **RN-01.** El precio de venta lo fija el vendedor en cada trato. El sistema solo lo registra.
- **RN-02.** Una venta registrada conserva su precio y su total aunque los precios sugeridos cambien después.
- **RN-03.** El precio de la arpía solo lo cambia el dueño.
- **RN-04.** Una venta a cuenta solo procede si el cliente no está bloqueado por plazo vencido y si el total no excede su límite de crédito disponible.
- **RN-05.** Liquidar la cuenta de un cliente reinicia su saldo y renueva su plazo de crédito.
- **RN-06.** El vendedor no se registra ni se reporta.
- **RN-08.** Solo se registran como clientes las personas con crédito. Las ventas de contado pueden hacerse sin cliente registrado.
- **RN-07.** Toda modificación a una venta, cuenta o precio queda en la bitácora con quién la hizo.

---

## 5. Requisitos no funcionales

### Arquitectura y calidad de código

- **RNF-01.** El código se escribe en **TypeScript en modo estricto**.
- **RNF-02.** El proyecto sigue **Clean Architecture**: el dominio no depende de Express, de la base de datos ni de HTTP.
- **RNF-03.** Las entradas se validan con **Zod** y los errores siguen una jerarquía propia con respuestas HTTP semánticas.
- **RNF-04.** El código se mantiene con **ESLint, Prettier**, hooks de Husky y mensajes de commit convencionales.

### Datos y consistencia

- **RNF-05.** Los datos se guardan en **PostgreSQL** mediante **TypeORM**, con migraciones y transacciones **ACID**. Una venta y su efecto en la cuenta del cliente se guardan de forma atómica.
- **RNF-06.** Los montos de dinero se manejan sin errores de redondeo (por ejemplo, en centavos).
- **RNF-07.** Los registros de la bitácora no se pueden editar ni borrar.

### Seguridad

- **RNF-08.** Autenticación con **JWT** y control de acceso por roles (**RBAC**).
- **RNF-09.** Las contraseñas se almacenan con hash (**Argon2id o bcrypt**).
- **RNF-10.** La API usa cabeceras de seguridad y CORS configurado (helmet, cors).

### Rendimiento y disponibilidad

- **RNF-11.** Las consultas pesadas, como los dashboards, usan **caché con Redis** con invalidación al registrar cambios.
- **RNF-12.** El sistema aprovecha varios núcleos (cluster) y se apaga de forma ordenada.
- **RNF-13.** **[PENDIENTE]** Tiempos de respuesta y número de usuarios simultáneos esperados.

### Operación y entrega

- **RNF-14.** La API se documenta con **OpenAPI/Swagger**.
- **RNF-15.** Pruebas automáticas con **Jest y Supertest**, con cobertura mínima de **80 %**.
- **RNF-16.** El sistema corre en **contenedores Docker** y se despliega en **AWS EC2** con **CI/CD en GitHub Actions**.
- **RNF-17.** Las alertas en tiempo real (por ejemplo, de crédito o ventas) usan **WebSockets**.
- **RNF-18.** La interfaz y los mensajes del sistema están en **español**.

---

## 6. Pendientes por definir

1. Abonos parciales y estado de cuenta de clientes.
2. De qué viaje sale cada venta (elección de la cajera o el más antiguo).
3. Conceptos que se descuentan al productor en la liquidación.
4. Permisos detallados de la cajera.
5. Si se activa la alerta por desviación de precio (RF-10).
6. Tiempos de respuesta y usuarios simultáneos esperados.