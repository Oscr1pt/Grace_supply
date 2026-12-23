# sale-payment-allocation Specification

## Purpose
Define el desglose verificable de los importes asignados a cada medio de una venta, sin confundir cobros con cambio ni reinterpretar el método de ventas anteriores.

## Requirements

### Requirement: Desglose de medios de pago validado por servidor

Una venta nueva SHALL persistir sus asignaciones de efectivo, tarjeta, transferencia y crédito en importes decimales exactos y dentro de la operación atómica de venta.

#### Scenario: Venta con pago combinado

- **WHEN** un operador autorizado distribuye el total entre dos o más medios
- **THEN** PostgreSQL recalcula subtotal, ITBIS y total, exige que las asignaciones sean positivas y sumen exactamente el total y confirma venta, líneas, inventario, asignaciones y crédito juntos.

#### Scenario: Asignaciones menores, mayores o de valor inválido

- **WHEN** las asignaciones no suman el total canónico o contienen un método, importe o precisión inválidos
- **THEN** la operación completa se rechaza sin venta, asignaciones, crédito ni cambios de inventario.

### Requirement: Crédito representa solo el saldo diferido

La porción asignada a crédito SHALL generar una cuenta por cobrar únicamente para cliente registrado activo y SHALL conservar las restricciones vigentes de vencimiento y elegibilidad.

#### Scenario: Venta con pago parcial y saldo a crédito

- **WHEN** una venta registrada asigna parte del total a medios inmediatos y parte a crédito
- **THEN** el crédito inicial equivale solo a la porción diferida y las asignaciones inmediatas no duplican ese saldo.

#### Scenario: Cliente ocasional intenta usar crédito

- **WHEN** una venta sin cliente registrado incluye una asignación a crédito
- **THEN** el servidor deniega la venta sin crear un perfil de cliente ni una cuenta por cobrar huérfana.

### Requirement: Métodos históricos no se infieren

Las ventas anteriores al nuevo desglose SHALL conservar sus valores originales y SHALL presentarse como históricas sin distribución detallada cuando no exista evidencia de método.

#### Scenario: Lectura de venta anterior sin asignaciones

- **WHEN** una pantalla o recibo consulta una venta histórica sin filas de desglose
- **THEN** conserva el tipo histórico contado/crédito y no inventa importes por efectivo, tarjeta o transferencia.
