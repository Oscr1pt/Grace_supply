# Design

## Context

Ver propuesta y deltas de `sale-payment-allocation`, `occasional-customer-sales` y operaciones financieras. Hoy `post_sale(jsonb)` es la autoridad, `sales.payment_type` solo acepta `contado`/`credito`, `sales.client_id` ya es nullable desde CHG-34 y exige un `client_name_snapshot` no vacío para ventas ocasionales; el crédito se crea por el total de una venta crédito. `NUMERIC(14,2)`, `reserve_business_operation`, `finish_business_operation`, política de ITBIS aprobada y snapshots de líneas existentes deben mantenerse.

## Compatibility inventory

| Record                | Existing contract / consumers                                                                                                                                                                                               | Preservation rule                                                                                                                                                                    |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `sales`               | `client_id`, `client_name_snapshot`, subtotal/tax/total, legacy `payment_type`, due date, tax policy snapshots and annulment fields; consumed by sale posting, history RPC, receipts, client history, dashboard and Reports | Keep all existing values and `contado`/`credito`; nullable client FK is already deployed. No historical payment allocation backfill.                                                 |
| `sale_lines`          | Sale FK plus item/SKU/name/price/quantity/tax snapshots; consumed by history receipt loading, reports only through existing aggregates, and annulment                                                                       | Preserve immutable line snapshots and existing stock/ITBIS posting.                                                                                                                  |
| `client_credits`      | Unique sale FK, client FK, total/paid/balance/status/due date; consumed by client credit workflows and annulment                                                                                                            | New credit total equals only the deferred allocation; immediate tenders never become `credit_payments`.                                                                              |
| `business_operations` | Actor/type/idempotency key, request hash and stored result; accessed through `post_sale` and `get_business_operation`                                                                                                       | Canonicalize payment allocations before reserving; same intent replays, changed allocation conflicts.                                                                                |
| Read models           | `search_sales_history` → `historyQueries.ts` / `sales.tsx`; `clientSales.js`; `dashboardSales.js`; `get_business_report`                                                                                                    | Add confirmed allocations to sale history/receipt contracts. Empty allocation means legacy/unknown, never a guessed method. Dashboard and Reports aggregate totals remain unchanged. |

Existing evidence includes `business.integration.test.mjs` tests for atomic sale, stock, credit, idempotency and walk-in behavior; `chg33-history.integration.test.mjs` for history contracts; `sales-tax-policy.test.mjs`/`chg25-sales-tax-policy.spec.mjs` for tax snapshots; and receipt policy/print tests. This Change extends those cases for mixed allocations, partial credit and blank occasional names.

## Goals / Non-Goals

**Goals:** introducir un contrato servidor aditivo que soporte asignación mixta, crédito parcial y consumidor ocasional, preservando lecturas históricas y reintentos.

**Non-Goals:** migrar o adivinar métodos de ventas antiguas, cambiar tasas/redondeo/recibos fiscales, permitir crédito ocasional o cambiar el flujo de caja (cambio en la etapa de caja).

## Decisions

- **Asignaciones nuevas por venta:** almacenar filas de asignación con `sale_id`, método (`efectivo`, `tarjeta`, `transferencia`, `credito`) e importe `NUMERIC(14,2)`, FK restrictiva y restricciones de positivo/dominio. Las filas nuevas se insertan en la transacción de `post_sale`; nunca son la autoridad de total antes del recálculo en servidor.
- **Totales y legado:** el servidor calcula líneas, ITBIS y total desde inventario/política vigentes; exige que el desglose sume exactamente el total. `payment_type` conserva su dominio y se asigna a `credito` si queda saldo diferido, de lo contrario `contado`. Mientras el flag de caja esté apagado, aceptar temporalmente el payload legado y derivar una única asignación solo para operaciones nuevas; jamás crear allocations retroactivas.
- **Crédito parcial:** crear `client_credits` solo si la porción de crédito es mayor que cero, con `total` igual a esa porción, `paid=0`, balance igual a ella y due date bajo validación actual. Métodos inmediatos no se copian a `credit_payments` (que representa abonos posteriores), evitando doble conteo.
- **Consumidor ocasional:** reutilizar `sales.client_id` nullable y `client_name_snapshot` introducidos por CHG-34; no recrear ni rellenar esa columna. El nombre se trimea/normaliza; vacío se vuelve `Consumidor final`. El cliente registrado conserva FK. Los créditos requieren FK y cliente activo.
- **Lectura/recibo:** joins y tipos aceptan null; recibos nuevos usan snapshot, registros viejos siguen usando la relación guardada. Sin allocation, la vista muestra la clasificación histórica y no atribuye un método concreto.
- **Compatibilidad y despliegue:** migración aditiva: crear tabla/índice de asignaciones y sustituir funciones conservando columnas y contratos anteriores. `client_name_snapshot` ya existe y no se backfill. `post_sale` mantiene el payload legado y el contrato. Se aplica primero; la UI integrada se despliega después. La activación de caja se difiere a su etapa. No borrar campos ni cambiar filas existentes.

## Risks / Trade-offs

- [Cambio del significado operativo del crédito parcial] → comparar `client_credits.total` y vistas de créditos, probar saldo antes/después, recibo y anulaciones sobre casos mixtos.
- [Consumidor ocasional rompe consultas que esperan cliente] → auditar todos los selects/joins, adaptar vistas y nullable typing; regresiones históricas con cliente registrado y ventas antiguas.
- [Reintento con otro desglose] → incluir asignaciones canonicalizadas en la huella idempotente y probar mismo key/same body y same key/changed body.
- [Rollback del frontend deja esquema ampliado] → rollback de Worker permitido; dejar migración y filas nuevas intactas; no revertir destructivamente.

## Compatibility and rollback

- Each allocation has a generated row identifier and a unique `(sale_id, method)` constraint. History reads return an empty allocation list for a sale with no evidence; they never infer cash/card/transfer from `payment_type`.
- During the transition, the old frontend payload (`payment_type` only) remains accepted. Only newly posted legacy requests receive one derived allocation: `contado` → `efectivo`, `credito` → `credito`. Existing operations and sales are untouched.
- If the frontend is rolled back after applying this migration, the prior UI can continue posting its legacy payload. Keep the additive table and functions in place; do not drop allocation rows or restore an older `post_sale` body automatically.
- A schema rollback is not part of this Change because it would discard verified payment evidence. Operational recovery is a forward fix or a frontend rollback while retaining the additive schema.

## Migration Plan

1. Ejecutar migración local en base vacía y clon con filas existentes; verificar FK, checks, grants, RLS y que conteos/valores previos no cambian. Reutilizar la columna nullable/snapshot ya existente sin backfill.
2. Probar `post_sale` de contado, cada método, combinación y crédito parcial con ITBIS apagado/activo según policy, consumidor ocasional, stock concurrente y respuesta incierta.
3. Aplicar solo después de revisión remota del plan; deploy compatible y sin activar aún el control de caja. Registrar compatibilidad del frontend legado.
4. En rollback de UI conservar funciones/tabla nuevas; no borrar asignaciones ni quitar nullable/snapshot.
