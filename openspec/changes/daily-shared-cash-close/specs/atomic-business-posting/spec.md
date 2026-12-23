## ADDED Requirements

### Requirement: Operaciones de cobro vinculadas a jornada abierta
Cuando el control de caja esté habilitado, una venta nueva o un pago de crédito MUST bloquear y validar la sesión abierta de la fecha local, y MUST persistir su vínculo con esa sesión junto con los demás efectos de la operación. Con el control deshabilitado, los contratos existentes permanecen compatibles.

#### Scenario: Contabilizar cobro con sesión abierta
- **WHEN** una operación autorizada de venta o abono obtiene la sesión abierta y válida
- **THEN** todos sus efectos financieros y el vínculo de caja se confirman en una sola transacción.

#### Scenario: Cierre concurrente
- **WHEN** un cierre compite con una venta o abono sobre la misma sesión
- **THEN** la operación se serializa respecto del estado de la sesión y nunca queda registrada fuera del cierre ni parcialmente.

#### Scenario: Rechazar cobro fuera de jornada
- **WHEN** el control está habilitado y no existe sesión abierta para la fecha de `America/Santo_Domingo`
- **THEN** la venta o el abono se rechazan sin cambiar saldo, inventario, documentos ni asignaciones.

#### Scenario: Compatibilidad con flag apagado
- **WHEN** el control permanece desactivado
- **THEN** el posting conserva su resultado anterior y no exige ni asigna una sesión de caja.
