# occasional-customer-sales Specification

## Purpose
Permitir ventas de contado a consumidores ocasionales sin exigir la creación de un cliente ni un nombre, manteniendo trazabilidad suficiente en el documento de venta.

## Requirements

### Requirement: Cliente ocasional sin nombre obligatorio

Una venta de contado SHALL poder guardarse sin una identidad de cliente registrada y SHALL conservar un nombre de presentación útil para historial y recibo.

#### Scenario: Cliente ocasional sin nombre

- **WHEN** se registra una venta ocasional y el nombre queda vacío
- **THEN** la venta conserva la etiqueta `Consumidor final`, no crea una fila en `clients` y su recibo puede consultarse.

#### Scenario: Cliente ocasional con nombre opcional

- **WHEN** el operador escribe un nombre para una venta ocasional
- **THEN** el snapshot del documento conserva ese texto normalizado sin convertirlo en un cliente registrado.

### Requirement: Cliente registrado conserva su relación

Las ventas seleccionadas para clientes registrados SHALL conservar su UUID, estado activo y comportamiento actual de crédito.

#### Scenario: Venta de cliente registrado

- **WHEN** el operador confirma una venta para un cliente activo
- **THEN** el documento conserva la relación UUID existente y las consultas de créditos/historial siguen vinculadas a ese cliente.
