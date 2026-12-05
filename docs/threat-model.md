# Modelo de amenazas (MVP)

Lista viva: cada amenaza tiene su control y, cuando existe, el test que lo verifica
(`supabase/tests/database/`).

| # | Amenaza | Control | Test |
|---|---|---|---|
| 1 | Un usuario se asigna rol admin | GRANT por columna (solo `full_name` y `phone`) + trigger `guard_protected_columns` + rol forzado a `client` en el alta | 01 #12, 02 #1 |
| 2 | Un cliente manipula precios, envío o total | Sin INSERT en `orders`; `create_order` calcula todo con datos de la base | 01 #15, 03 #11-15 |
| 3 | Un cliente marca su pedido como entregado o pagado | Sin UPDATE en `orders`; transiciones solo por RPC con máquina de estados | 01 #16, 03 #29 |
| 4 | Leer o modificar pedidos de otro (IDOR) | RLS por participante; las RPC verifican propiedad y responden `NOT_FOUND` | 03 #16-20, #34, #45, #47 |
| 5 | Enumerar IDs ajenos | Recurso ajeno = `NOT_FOUND`, igual que uno inexistente | 03 #18, #20 |
| 6 | Exposición del domicilio del cliente | Comercio: vista sin domicilio. Repartidor: solo después de tomar el pedido y mientras está en curso | 03 #24, #31, #37 |
| 7 | Seguimiento del repartidor fuera de servicio | Ubicación visible solo para el cliente del pedido en curso | 03 #39 |
| 8 | Dos repartidores toman el mismo pedido | `FOR UPDATE SKIP LOCKED` + condición `driver_id is null` | 03 #33 |
| 9 | Repartidor acumula efectivo sin rendir | `cash_limit` verificado al tomar pedidos en efectivo | 03 #43 |
| 10 | Cuenta de admin comprometida solo con contraseña | Las políticas y RPC de admin exigen `aal2` (MFA TOTP) | 02 #6-8 |
| 11 | Usuario suspendido sigue operando | Los helpers de rol leen `status` de la base en cada consulta | 02 #19-20 |
| 12 | Filtración de detalles internos en errores | Códigos estables (`private.fail`), handler de Edge Functions que solo devuelve `code` + `requestId` | 03 #5, tests de `packages/shared` |
| 13 | Funciones SECURITY DEFINER secuestradas por `search_path` | Todas fijan `search_path = ''` y califican objetos con su esquema | 01 #3 |
| 14 | Endpoints nuevos expuestos sin querer | `auto_expose_new_tables: false`, revocación de privilegios por defecto, RLS en todas las tablas | 01 #1-2 |
| 15 | Clave `service_role` en el cliente | Solo `anon` en apps; `assertNoSecretsInPublicEnv` corta el arranque | tests de `packages/shared` |
| 16 | Fuerza bruta y abuso | Límites de Supabase Auth + rate limit por IP y usuario en Edge Functions + límite de pedidos activos | — |
| 17 | Pedidos duplicados por reintentos | `client_request_id` único por cliente (idempotencia) | 03 #2 |
| 18 | Webhook de pago falsificado | Firma HMAC-SHA256 (`x-signature`) verificada en tiempo constante, mismo algoritmo que el SDK oficial | `mercadopago.test.ts` |
| 19 | Notificación con datos manipulados | Del webhook solo se usa el ID; el pago se consulta en la API de MP con nuestro token | — |
| 20 | Pedido marcado como pagado sin pago real | Solo `service_role` ejecuta `mp_record_payment` (GRANT + verificación del JWT); valida monto exacto, ARS y modo live/prueba | 05 #1-4, #10-16 |
| 21 | Notificaciones repetidas o simultáneas | Un registro por pago (`mp_payment_id` único) + bloqueo por pago | 05 #18 |
| 22 | Cobrar dos veces o cobrar un pedido cancelado | Se registra sin marcar el pedido y se lista en el panel para devolución | 05 #19-20, #22 |
| 23 | Preparar pedidos que nunca se pagaron | `merchant_accept_order` rechaza pedidos MP sin pagar (`PAYMENT_PENDING`) | 05 #5, #23 |
| 24 | Link de pago por un monto alterado | El monto sale de la base (`get_order_for_payment`), no de la solicitud | 05 #7-9 |
| 25 | Zonas superpuestas o mal cargadas | RPC de admin: polígono válido, dentro de la región, sin superposición y sin dejar comercios afuera | 04 #5-13 |

## Riesgos aceptados o pendientes

- **Pedidos de Mercado Pago sin pagar:** quedan en `CREATED` sin vencer. Falta cancelarlos automáticamente pasado un tiempo (tarea programada).
- **Devoluciones:** se detectan y se listan en el panel, pero se hacen a mano desde Mercado Pago.
- **Antigüedad del `ts` del webhook:** no se rechazan notificaciones viejas. Reprocesarlas no tiene efecto (idempotencia y consulta a la API), y rechazarlas podría perder reintentos legítimos de MP.
- **CAPTCHA:** desactivado en local. Activarlo (Turnstile) antes de abrir el registro en producción.
- **Datos de contacto entre participantes:** el comercio y el repartidor todavía no ven nombre ni teléfono del cliente. Se agregará una RPC con datos mínimos y solo durante el pedido.
- **Revocación de sesión:** suspender una cuenta la bloquea en la base de inmediato, pero el JWT sigue siendo válido hasta que expira (1 h) para llamadas que no tocan la base.
