# Tasks

## 1. Layout y navegación

- [x] 1.1 Trasladar la distribución POS aprobada a `/sales` con pestañas Productos, Historial y Cuadres más panel de venta persistente; verificar navegación sin pérdida de estado con prueba Playwright.
- [x] 1.2 Mantener filtros, paginación y acciones actuales de Historial y reutilizar `CashControlActions` para Cuadres; probar permisos y estados de caja con flag apagado/encendido.

## 2. Catálogo y carrito persistente

- [x] 2.1 Integrar catálogo con búsqueda por nombre/SKU y el escáner existente; probar resultados exactos, no encontrados, inactivos y stock cero.
- [x] 2.2 Integrar líneas, cantidades, edición y eliminación en el panel permanente; probar persistencia al alternar pestañas y límites de stock.
- [x] 2.3 Limitar el carrito a tres filas visibles con scroll interno independiente; medir y capturar data-fit en 1280×720, 1366×768, 1440×900 y 1920×1080.

## 3. Cobro y confirmación

- [x] 3.1 Implementar controles para efectivo, tarjeta, transferencia y crédito, saldo pendiente, efectivo entregado y cambio; cubrir cálculos de UI con pruebas unitarias.
- [x] 3.2 Conectar asignaciones y cliente al posting existente sin alterar impuestos, stock, crédito, recibo o idempotencia; ejecutar integración local para pagos simples/combinados y consumidor final.
- [x] 3.3 Bloquear confirmación con saldo pendiente, crédito inelegible, política no aprobada o jornada cerrada; probar errores de servidor y ausencia de cambios parciales.

## 4. Regresión y documentación

- [x] 4.1 Ejecutar regresiones de Ventas, pagos, caja, recibos, TypeScript, ESLint focalizado, build y OpenSpec strict; documentar cualquier bloqueo manual sin declarar PASS por mocks.
- [x] 4.2 Verificar que la incidencia de activación de caja siga registrada y que el POS no rebaje la autorización; actualizar el estado de esta Change con evidencia.
