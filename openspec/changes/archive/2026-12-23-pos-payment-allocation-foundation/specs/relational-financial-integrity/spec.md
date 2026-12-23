# Spec Delta

## ADDED Requirements

### Requirement: Snapshot de consumidor ocasional

Una venta ocasional SHALL conservar un snapshot de presentación independiente del perfil de cliente, mientras las ventas registradas mantienen su FK.

#### Scenario: Perfil asociado se edita posteriormente

- **WHEN** se cambia el nombre de un cliente después de una venta registrada
- **THEN** la venta conserva su UUID y el documento muestra los snapshots existentes según su contrato; no se cambia ni se duplica el historial.

#### Scenario: Venta ocasional sin relación de cliente

- **WHEN** una operación autorizada registra una venta de contado ocasional
- **THEN** el documento guarda un snapshot no vacío y no requiere una FK a `clients`.

### Requirement: Desglose nuevo sin backfill de métodos

El almacenamiento añadido SHALL permitir leer ventas existentes sin crear filas de asignación ni inferir su método histórico.

#### Scenario: Migración sobre ventas ya registradas

- **WHEN** se aplica la migración de desglose sobre una base con ventas
- **THEN** los registros, importes, FK, claves únicas y auditorías existentes permanecen iguales y los métodos nuevos quedan ausentes en ventas históricas.
