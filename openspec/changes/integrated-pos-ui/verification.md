# Verificación — Integrated POS UI

Fecha: 2026-12-23

## Automatización

- Unitarias (`npm test -- --test-reporter=dot`): **264 PASS, 0 FAIL, 6 SKIP**.
- Playwright `tests/browser/integrated-pos-ui.spec.mjs`: **PASS** con sesión y respuestas sintéticas; valida navegación entre Productos/Historial/Cuadres, conservación del carrito, búsqueda SKU, añadido repetido, scroll interno de tres filas y ausencia de overflow/scroll general en 1280×720, 1366×768, 1440×900 y 1920×1080. Esto es evidencia de interfaz, no de persistencia ni autorización real.
- Integración local de pagos/posting: la evidencia de la Change `pos-payment-allocation-foundation` cubre pagos simples y combinados, consumidor final, idempotencia, inventario y reglas de servidor; no se volvió a ejecutar porque esta Change no modifica RPC, migraciones ni lógica de posting.
- TypeScript (`tsc --noEmit`): **PASS**.
- ESLint focalizado en `sales.tsx`, helper de asignaciones y pruebas: **PASS**.
- Prettier check de archivos tocados: **PASS**.
- Build de desarrollo (`npm run build:dev`): **PASS**.
- OpenSpec strict: **PASS**.
- `git diff --check`: **PASS**.

## Regresión de impresión

La ejecución conjunta de Playwright para impresión se detuvo en la prueba de etiqueta de 25×12 mm: la página de fixtures respondió **404 Page not found** y `page.waitForFunction` agotó 30 s. La prueba no alcanzó la interfaz de impresión; no hay evidencia de regresión de producto. La impresión de etiquetas y recibos ya tenía pruebas aprobadas antes de esta Change, y sus componentes no fueron modificados aquí. La reejecución queda inconclusa por el harness; no se contabiliza como PASS nuevo.

## Alcance de evidencia

La prueba de interfaz nueva usa datos sintéticos interceptados y no afirma autenticación real ni persistencia. Se conservan sin cambios los servicios de caja, el guardado `post_sale`, RLS, permisos y la incidencia manual previa sobre autorización al activar caja. El QA manual integrado de caja sigue pendiente para `pos-cash-integrated-qa`.
# Refinamiento aprobado del panel de venta

- Referencia: `Grace_Supply_POS_Refinado.html`. Se trasladaron el orden cliente → escáner → carrito → cobro y la fila horizontal de importes. El catálogo es el punto de selección manual. Se reutilizaron los controles y tokens del POS.
- Playwright comprobó 1280×720, 1366×768, 1440×900 y 1920×1080. Con cuatro artículos se ven tres filas completas y el carrito tiene desplazamiento propio. El pago simple cabe dentro del panel. Cancelar, Confirmar venta y los tres importes permanecen dentro del viewport.
- A 1280×720, con efectivo, tarjeta, transferencia y crédito, el cuerpo se desplaza hasta el vencimiento y las acciones y los importes siguen visibles. La prueba también conserva el carrito al alternar las pestañas y agrega un SKU desde el escáner.
- Las mediciones usan datos interceptados y dejan capturas `test-results/integrated-pos-refined-*.png`. Los pagos se cubren además con nueve pruebas unitarias focalizadas. El recorrido final con las cuentas de QA queda disponible en el entorno local.

## Marca en el catálogo de Ventas

- QA manual aprobado por el propietario para mostrar la marca debajo del nombre, omitirla cuando está vacía y buscar por marca sin perder nombre, SKU ni identificador.
- El QA local comprobó búsquedas parciales, equivalencia de mayúsculas y acentos, productos sin marca, tarjetas de altura uniforme y paginación visible en los cuatro tamaños del perfil.
- La migración 20261228194500 agrega solo la marca a la vista de lectura existente. El ensayo local verificó los resultados con las cuentas de administrador y operador y conservó las restricciones de acceso.
