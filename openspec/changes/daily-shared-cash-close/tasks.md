# Tasks

## 1. Flag, permiso y esquema aditivo

- [x] 1.1 Agregar `cash_control_enabled` default false y permiso explícito `cash` para empleados; actualizar tipos y formularios de Ajustes/Empleados y demostrar default, control de admin y compatibilidad con pruebas focalizadas.
- [x] 1.2 Crear migración aditiva para jornadas, movimientos, cierres/conteos por método y referencias nullable; verificar unicidad diaria, numeric/check/FK, RLS/grants y cero backfill en base local limpia y con datos sintéticos anteriores.

## 2. RPC y operaciones de caja

- [x] 2.1 Implementar RPC autorizadas e idempotentes de apertura y consulta de jornada; probar administrador, permiso cash, empleado sin permiso, usuario inactivo y anónimo en PostgreSQL.
- [x] 2.2 Implementar movimientos manuales de entrada/salida con método y concepto, vinculados a jornada abierta y auditoría; probar límites, repetición idempotente y rechazo de escritura REST directa.
- [x] 2.3 Implementar cierre atómico con totales esperados/verificados/diferencias por método, créditos informativos, motivo obligatorio ante diferencias e historial filtrado/paginado; comparar importes exactos con fixtures SQL.

## 3. Integración con contabilización existente

- [x] 3.1 Extender `post_sale` para tomar y bloquear la jornada cuando el flag está activo, persistir el vínculo con sesión y rechazar posting sin jornada; demostrar que con flag apagado el contrato y resultado existentes permanecen intactos.
- [x] 3.2 Extender abonos de clientes/proveedores y reversiones para vincular método, signo y jornada de forma atómica; probar saldos, concurrencia y reversiones sin duplicación.
- [x] 3.3 Mostrar anulaciones como evidencia informativa sin inventar devoluciones; probar que solo una salida manual explícita cambia los importes esperados por método.

## 4. Integración de interfaz

- [x] 4.1 Crear servicio tipado para estado/apertura/movimientos/cierre/historial y probar contratos, permisos denegados, errores, períodos vacíos y respuestas obsoletas.
- [x] 4.2 Integrar acciones Abrir caja y Cuadrar caja en el encabezado actual de Ventas; cubrir apertura, fondo, responsable y estados flag off/on con Playwright.
- [x] 4.3 Añadir movimiento manual, captura de importes por método, cálculo de diferencias, validación del motivo y detalle de crédito/anulaciones; verificar cálculos y confirmación de cierre con Playwright.
- [x] 4.4 Añadir historial con período, responsable, estado, resultado y paginación; validar filtros, navegación y diseño a 1280×720, 1366×768, 1440×900 y 1920×1080 sin scroll general innecesario.

## 5. Seguridad, concurrencia y regresión

- [x] 5.1 Probar autorización SQL directa, RLS, grants, perfil revocado, flag apagado, falta/cierre de sesión y aislamiento entre empleados; verificar que no haya escritura financiera directa.
- [x] 5.2 Probar carrera entre posting y cierre, apertura/cierre duplicados, límites de día en `America/Santo_Domingo`, totales por método, abonos, reversiones y rollback integral en PostgreSQL local aislado.
- [x] 5.3 Ejecutar unitarias, integración SQL/Auth/PostgREST disponible, Playwright, TypeScript, ESLint focalizado, Prettier en modo check, build, OpenSpec strict y `git diff --check`; dejar pasos de QA manual sin activar producción.

## 6. Refinamiento de QA: varios turnos en la misma fecha

- [x] 6.1 Aplicar localmente `20261224130000_allow_multiple_cash_shifts_per_day.sql`. Se conservó el índice único de turno abierto y se comprobó que las jornadas y cierres existentes quedaron intactos.
- [x] 6.2 Verificar en PostgreSQL el segundo turno, sus ventas, su fondo, sus movimientos y su cierre, así como paginación, idempotencia y rechazo de cambios al primer cierre. La prueba con dos conexiones comprobó el bloqueo del índice único. Las pruebas SQL terminaron en rollback.
- [x] 6.3 Verificar con Playwright que Abrir caja vuelve a estar disponible tras cerrar y que el historial muestra el turno anterior cerrado y el nuevo abierto. Las respuestas de esta prueba visual son sintéticas.
