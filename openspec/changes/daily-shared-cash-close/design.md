# Design

## Context

La base ya tiene permisos por perfil, `settings` singleton, posting atómico e idempotente, asignaciones de venta por método, abonos y reversiones auditadas. Esta Change conserva esos contratos y agrega únicamente evidencia de jornadas nuevas; no clasifica registros históricos sin sesión.

## Goals / Non-Goals

**Goals:** mantener una sola caja física, permitir varios turnos sucesivos por fecha dominicana, autorizar cada operación en PostgreSQL, enlazar cobros al turno abierto y conservar un snapshot de cierre por método con motivo de diferencias.

**Non-Goals:** rediseñar el POS integrado, crear una segunda caja, inferir devoluciones, convertir compras en gastos o movimientos automáticos, reescribir documentos históricos, modificar reportes generales o introducir integraciones externas de tarjeta/transferencia.

## Decisions

1. **Flag y permiso opt-in.** Agregar `settings.cash_control_enabled NOT NULL DEFAULT false`. Un administrador activo puede cambiarlo desde Ajustes; su apagado no borra ni altera jornadas. Agregar el permiso de empleado `cash`, otorgado solo de forma explícita, con administrador activo como acceso implícito. Esto permite controlar las acciones de caja sin dar permisos financieros generales.

2. **Modelo aditivo e histórico.** Crear `cash_sessions` con fecha de negocio única, fondo y actor de apertura; `cash_movements` para entradas/salidas manuales con método; y un cierre único con filas esperadas/verificadas/diferencia por método. Agregar referencias nullable a sesión en ventas, pagos y reversiones nuevas. No se asignan sesiones ni métodos a filas existentes.

3. **Método real y no doble conteo.** El cierre suma asignaciones de venta no-crediticias, abonos de clientes como entrada, pagos de proveedores como salida, reversiones con signo contrario y movimientos manuales firmados. El fondo inicial se suma únicamente a efectivo. Crédito de venta se muestra informativo. Compras pagadas desde efectivo de caja solo se reflejan mediante salida manual, nunca también como gasto. Una anulación no demuestra que hubo devolución: se muestra como evidencia informativa y solo una salida manual registrada representa una devolución efectiva.

4. **RPC autorizadas y atómicas.** Lectura y mutaciones usan RPC con `SECURITY DEFINER`, `search_path` fijo, referencias calificadas, `REVOKE` de `PUBLIC`/`anon` y `GRANT` explícito. Cada operación exige perfil activo y permiso `cash` o admin, reserva/idempotencia mediante `business_operations` y completa auditoría en la transacción. Las tablas no aceptan escrituras directas del cliente.

5. **Concurrencia y calendario.** El día de caja se deriva del reloj de PostgreSQL en `America/Santo_Domingo`. Venta, abono y cierre bloquean la fila de la misma sesión antes de contabilizar. Tras el cierre se necesita un nuevo turno para seguir operando. El índice único parcial admite un solo turno abierto globalmente y la relación única con el cierre conserva el original. Las anulaciones informativas se incluyen solo en el intervalo del turno en el que ocurrieron.

6. **Integración UI gradual.** Mantener el diseño actual de Ventas hasta la Change de POS integrado. Añadir Abrir caja/Cuadrar caja al encabezado existente y abrir paneles o diálogos de apertura, movimientos, cierre e historial desde esa ruta. No crear entrada lateral; esconder las acciones si el flag está apagado y mostrar errores/estados distintos de saldos cero.

7. **Cierre de varios métodos.** Los métodos conciliables son efectivo, tarjeta, transferencia, otro y cheque, conforme a los métodos persistidos actualmente. El medio crédito no se cuenta como recaudación. Diferencias se calculan en PostgreSQL a partir de importes verificados; puede cerrarse con diferencia solo cuando se proporciona un motivo.

## Risks / Trade-offs

- [Activación accidental bloquearía ventas sin apertura] → mantener default false, requerir administrador activo, mostrar advertencia y probar compatibilidad apagada.
- [Una venta compitiendo con el cierre podría quedar fuera del corte] → ambos bloquean la misma sesión; prueba concurrente en PostgreSQL.
- [Un método histórico es desconocido] → no backfill ni inferencia; solo sesiones y movimientos vinculados después de habilitar el flag.
- [Anulación no equivale a devolución efectiva] → no generar salida automáticamente; el usuario registra la devolución real con método y concepto.
- [Deshabilitar flag con jornada abierta permitiría bypass] → rechazar apagarlo mientras exista una jornada abierta; conserva seguridad del cierre.
- [Abonos de proveedor y cliente tienen sentidos opuestos] → derivar signo de la FK de crédito en SQL y cubrir ambos casos.

## Migration Plan

1. Aplicar migración aditiva local: columna flag default false, permiso `cash`, tablas/índices, referencias nullable y RPC con grants mínimos.
2. Ejecutar pruebas SQL con base local aislada, cuentas autenticadas sintéticas, fixtures con rollback y pruebas concurrentes.
3. Probar la interfaz con flag apagado y, localmente, habilitado; no aplicar migraciones remotas.
4. Para revertir una publicación futura, primero apagar el flag cuando no haya jornada abierta y volver al frontend anterior. No borrar jornadas, cierres ni movimientos; la migración se conserva forward-only.

## Open Questions

El historial conserva los filtros de período, responsable, estado y resultado. Su orden es fecha comercial, hora de apertura e identificador.
