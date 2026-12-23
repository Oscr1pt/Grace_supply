# Spec Delta

## Purpose

Define una experiencia de punto de venta integrada donde catálogo, historial, cuadres y carrito conviven en la pantalla Ventas, conservando la integridad de los contratos financieros existentes.

## ADDED Requirements

### Requirement: Paneles permanentes y navegación de trabajo
La pantalla Ventas SHALL conservar un panel de venta visible mientras el usuario alterna entre Productos, Historial y Cuadres, y SHALL preservar el carrito y sus asignaciones durante esos cambios.

#### Scenario: Cambiar de pestaña con una venta activa
- **WHEN** el usuario cambia entre Productos, Historial y Cuadres con líneas en el carrito
- **THEN** el carrito, cliente, cantidades y cobro permanecen intactos hasta confirmar o cancelar la venta.

#### Scenario: Consultar historial existente
- **WHEN** el usuario abre Historial
- **THEN** se conservan los filtros, columnas, paginación, permisos y acciones ya disponibles para ventas.

### Requirement: Catálogo y selección de productos
El panel Productos SHALL permitir localizar y agregar productos autorizados por nombre, SKU o código de barras, conservando selección manual, escaneo exacto y validaciones de disponibilidad.

#### Scenario: Selección mediante catálogo o búsqueda
- **WHEN** el usuario filtra el catálogo y agrega un producto
- **THEN** la venta usa el UUID del producto y la lógica existente de cantidades, precio, impuestos y stock.

#### Scenario: Escaneo consecutivo
- **WHEN** el usuario escanea varias veces el mismo SKU válido
- **THEN** se incrementa una sola línea en una unidad por escaneo, sin perder incrementos ni superar existencias.

#### Scenario: Producto no disponible
- **WHEN** el producto es inactivo, ambiguo, no existe o no tiene stock suficiente
- **THEN** no se agrega una línea inválida y la interfaz comunica el resultado sin cambiar las reglas del servidor.

### Requirement: Cobro individual o combinado
El panel permanente SHALL capturar efectivo, tarjeta, transferencia o crédito y mostrar el saldo restante, sin tratar el efectivo entregado como una asignación adicional.

#### Scenario: Cobro combinado completo
- **WHEN** el usuario combina dos o más métodos y sus asignaciones completan el total
- **THEN** el panel muestra saldo pendiente cero y el posting existente recibe las asignaciones exactas.

#### Scenario: Efectivo entregado y cambio
- **WHEN** el importe recibido en efectivo supera la asignación de efectivo
- **THEN** se calcula el cambio como dato de presentación y solo se envía al servidor la asignación destinada a la venta.

#### Scenario: Crédito con cliente elegible
- **WHEN** el usuario asigna una porción a crédito
- **THEN** solo un cliente registrado activo elegible puede continuar y se conservan las validaciones de vencimiento y servidor.

#### Scenario: Cobro incompleto
- **WHEN** queda saldo pendiente o la distribución no coincide con el total
- **THEN** no se permite confirmar la venta.

### Requirement: Cuadres desde el POS
La pestaña Cuadres SHALL presentar las acciones e historial de caja diarios existentes sin duplicar sesiones ni permitir operaciones fuera de la autorización y el estado de caja vigentes.

#### Scenario: Cuadres sujetos a control opt-in
- **WHEN** el control de caja está desactivado o el usuario no tiene autorización
- **THEN** la interfaz conserva el estado desactivado o denegado y no altera permisos ni datos de caja.

#### Scenario: Jornada cerrada
- **WHEN** el usuario intenta confirmar una venta después del cierre con el control habilitado
- **THEN** el servidor existente rechaza el posting y no cambian ventas, saldos ni inventario.

### Requirement: Disposición ajustada a pantalla
La pantalla del POS SHALL usar el espacio de trabajo sin scroll general innecesario y SHALL mantener accesibles los controles aprobados en los viewports objetivo.

#### Scenario: Carrito con más de tres líneas
- **WHEN** el carrito contiene cuatro o más productos
- **THEN** se muestran como máximo tres filas completas y solo el listado de líneas tiene scroll vertical interno.

#### Scenario: Viewport de escritorio objetivo
- **WHEN** la pantalla se muestra a 1280×720, 1366×768, 1440×900 o 1920×1080
- **THEN** catálogo, carrito, importes y acciones de confirmación no se superponen ni generan scroll de página.
