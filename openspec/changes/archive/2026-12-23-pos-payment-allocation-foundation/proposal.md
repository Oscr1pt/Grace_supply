# Proposal

## Why

El contrato actual de `post_sale` permite un solo `payment_type` (`contado`/`credito`) y `sales.client_id` es obligatorio. El POS aprobado necesita repartir una venta entre varios medios y permitir venta ocasional sin nombre, manteniendo la autoridad financiera en PostgreSQL y sin reinterpretar ventas históricas.

## What Changes

- Añadir almacenamiento aditivo para asignaciones de pago en ventas, con método e importe exactos y soporte para crédito parcial.
- Permitir ventas ocasionales sin cliente registrado; persistir `Consumidor final` cuando el nombre se omita.
- Mantener `payment_type` como clasificación histórica compatible (`contado` o `credito`) y conservar créditos, recibos, ITBIS, inventario, anulaciones e idempotencia.
- No inferir ni rellenar métodos de pago para ventas anteriores a la activación.

## Capabilities

### New Capabilities

- `sale-payment-allocation`: persistencia y validación de uno o varios métodos de pago por venta.
- `occasional-customer-sales`: venta de contado a consumidor ocasional sin nombre ni perfil de cliente.

### Modified Capabilities

- `atomic-business-posting`: asignaciones y crédito parcial atómicos, autorizados e idempotentes.
- `relational-financial-integrity`: snapshots de comprador opcionales y relaciones nuevas sin backfill inventado.
- `safe-sales-purchases-ui`: conservar el flujo de venta y sus errores bajo el contrato ampliado.

## Impact

Migración incremental; `post_sale`, tipos y respuesta de negocio; lectura de ventas/recibos; pruebas de PostgreSQL, contrato y regresión. No requiere dependencias de interfaz nuevas. La migración debe ser compatible con filas existentes y la UI anterior durante el periodo de despliegue.
