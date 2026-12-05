# Matriz de permisos

Fuente de verdad: las migraciones en `supabase/migrations/`. Este documento las
resume; si no coinciden, manda la base y hay que corregir este archivo.

Cada acceso pasa **dos controles**:

1. **GRANT**: qué operación y qué columnas puede tocar el rol de la API (`anon` / `authenticated`).
2. **RLS**: sobre qué filas (propiedad del recurso).

Las escrituras sensibles (pedidos, estados, dinero, roles) no tienen GRANT:
solo se hacen con funciones RPC que validan rol, propiedad y estado.

## Lectura

| Recurso | Público (sin sesión) | Cliente | Repartidor | Comercio | Admin (con MFA) |
|---|---|---|---|---|---|
| `profiles` | — | El propio | El propio | El propio | Todos |
| `zones` | Activas | Activas | Activas | Activas | Todas |
| `merchants` (tabla base) | — | — | — | El propio | Todos |
| `merchants_public` (vista) | Aprobados en zona activa | Igual | Igual | Igual | Igual |
| `products` | Disponibles de comercios públicos | Igual | Igual | + todos los suyos | Todos |
| `drivers` | — | — | El propio | — | Todos |
| `orders` (tabla base, con domicilio) | — | Los suyos | Asignados **en curso** | — | Todos |
| `merchant_orders` (vista, sin domicilio) | — | — | — | Los de su comercio | — |
| `driver_order_history` (vista, sin domicilio) | — | — | Los suyos | — | — |
| `order_items` / `order_events` | — | De sus pedidos | De sus pedidos | De su comercio | Todos |
| `audit_log` | — | — | — | — | Todo |
| `mp_payments` | — | — | — | — | Todo |
| Ubicación del repartidor | — | Solo pedido en curso (`get_order_driver_location`) | La propia | — | Todas |
| Pedido en curso con retiro, entrega, nombre y teléfono del cliente | — | — | Solo el suyo, asignado o en camino (`driver_get_active_order`); deja de verlo al entregarse o cancelarse | — | — |

## Escritura

| Acción | Quién | Cómo |
|---|---|---|
| Editar nombre y teléfono propios | Cualquier usuario activo | `UPDATE profiles` (solo esas columnas) |
| Cambiar rol o estado de una cuenta | Admin | `admin_review_driver`, `admin_review_merchant`, `admin_set_profile_status` |
| Crear un admin | Nadie desde la app | SQL manual en el dashboard (ver README) |
| Solicitar ser repartidor o comercio | Cliente | `request_driver_account`, `request_merchant_account` |
| Editar el comercio propio | Comercio no suspendido | `UPDATE merchants` (nombre, tiempo de preparación, referencia, abierto/cerrado) |
| Comisión, zona, ubicación y estado del comercio | Admin | `admin_review_merchant` |
| Crear y editar productos | Dueño del comercio | `INSERT`/`UPDATE products` (no puede cambiar `merchant_id`) |
| Cotizar pedido (ver total antes de confirmar) | Cliente | `quote_order` (mismo cálculo que `create_order`; no crea nada) |
| Crear pedido | Cliente | `create_order` (precios, envío y total calculados en la base) |
| Cancelar pedido | Cliente (solo `CREATED`), comercio (rechazo en `CREATED`), admin (cualquier estado no final) | `client_cancel_order`, `merchant_reject_order`, `admin_cancel_order` |
| Aceptar, preparar, marcar listo | Dueño del comercio | `merchant_accept_order`, `merchant_start_preparing`, `merchant_mark_ready` |
| Conectarse, enviar ubicación | Repartidor aprobado | `driver_set_online`, `driver_update_location` |
| Tomar, retirar, entregar | Repartidor aprobado (tomar), repartidor asignado (resto) | `driver_claim_order`, `driver_mark_picked_up`, `driver_mark_delivered` |
| Liquidar efectivo del repartidor | Admin | `admin_settle_driver_cash` |
| Zonas y tarifas | Admin | `admin_create_zone`, `admin_update_zone` (validan polígono; auditado) |
| Generar link de pago de Mercado Pago | Cliente dueño de un pedido MP pendiente | Edge Function `mp-create-preference` |
| Marcar un pedido MP como pagado | Solo el webhook (`service_role`) tras verificar firma y consultar MP | `mp_record_payment` |

## Máquina de estados del pedido

```
CREATED ──(comercio acepta)──▶ ACCEPTED_BY_MERCHANT ──▶ PREPARING ──▶ READY_FOR_PICKUP
   │                                                                     │
   ├─(cliente cancela / comercio rechaza)─▶ CANCELLED      (repartidor toma)
   │                                                                     ▼
   └──────────────(admin, desde cualquier estado no final)──▶ CANCELLED  ASSIGNED_TO_DRIVER
                                                                         │
                                                              PICKED_UP ◀┘
                                                                  │
                                                              DELIVERED
```
