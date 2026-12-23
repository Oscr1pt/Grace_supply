# Spec Delta

## ADDED Requirements

### Requirement: Asignaciones de pago atómicas e idempotentes

Las asignaciones por medio y el crédito resultante SHALL compartir la transacción, autorización, bloqueo de stock y clave de idempotencia de la venta.

#### Scenario: Reintento de venta combinada con respuesta incierta

- **WHEN** una venta combinada ya hizo commit y el cliente repite la misma intención con su clave original
- **THEN** el servidor devuelve la venta y desglose confirmados sin duplicar líneas, asignaciones, crédito, efecto de caja ni salida de inventario.

#### Scenario: Clave repetida con desglose distinto

- **WHEN** se reusa una clave de operación confirmada cambiando la distribución entre métodos
- **THEN** el servidor devuelve conflicto y no modifica ni revela otra operación.
