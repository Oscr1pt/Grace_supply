# Tasks

## 1. Contrato y esquema aditivo

- [x] 1.1 Revisar todas las consultas y respuestas de venta/recibo/crédito; documentar columnas y consumidores históricos y demostrar el mapa con pruebas actuales.
- [x] 1.2 Crear migración aditiva para asignaciones de pago con FK, `NUMERIC(14,2)`, checks e índice; reutilizar `client_name_snapshot` nullable existente, sin backfill. Validar en DB vacía y clon sintético con ventas existentes sin alterar filas previas.
- [x] 1.3 Actualizar tipos de DB y contratos JS/TS para métodos nuevos, asignación opcional y `client_id` nullable; pasar TypeScript.

## 2. Posting autorizado e idempotente

- [x] 2.1 Extender `post_sale` para recalcular ITBIS/totales en servidor y validar suma exacta de métodos antes de escribir; probar pagos simples/combinados e importes inválidos en PostgreSQL.
- [x] 2.2 Persistir crédito solo por la porción diferida y snapshots del consumidor ocasional; probar crédito registrado/ocasional, vencimiento, stock y rollback atómico.
- [x] 2.3 Preservar payload legado durante la transición y hash idempotente con desglose completo; probar reintento igual y conflicto al cambiar asignaciones.
- [x] 2.4 Adaptar lecturas/detalle/recibo con fallback histórico sin inventar métodos; probar ventas previas y nuevas mediante contrato y regresión de impresión.

## 3. Verificación de seguridad y compatibilidad

- [x] 3.1 Comprobar grants, SECURITY DEFINER/search_path existentes, `require_business_permission`, RLS y ausencia de escritura directa; ejecutar pruebas autenticadas admin/empleado/sesión inválida.
- [x] 3.2 Ejecutar suite SQL de límites monetarios, concurrencia de stock, idempotencia y anomalías de datos; verificar que cada fallo revierte toda la operación.
- [x] 3.3 Preparar notas de compatibilidad/rollback de la migración y ejecutar OpenSpec strict y `git diff --check`.
