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
