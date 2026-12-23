# Spec Delta

## ADDED Requirements

### Requirement: Lectura compatible con ventas históricas y mixtas

La interfaz SHALL distinguir desglose nuevo confirmado de tipo histórico legado y MUST mostrar el total y el crédito sin sumar dos veces asignaciones.

#### Scenario: Historial sin desglose nuevo

- **WHEN** el operador abre una venta anterior que solo tiene `payment_type`
- **THEN** la UI conserva el dato original y no presenta efectivo, tarjeta o transferencia como hechos.

#### Scenario: Venta nueva con métodos combinados

- **WHEN** el operador consulta una venta con asignaciones persistidas
- **THEN** el recibo y detalle muestran las asignaciones confirmadas y el total canónico sin alterar ITBIS, líneas ni precio histórico.
