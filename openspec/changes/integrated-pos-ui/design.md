# Design

## Context

`/sales` conserva ahora un formulario de venta y el historial en la misma ruta; `CashControlActions` ya ofrece apertura, movimientos, cierre e historial, y el Change anterior agregó el contrato de asignaciones de pago. La maqueta POS aprobada define el layout y el presupuesto de scroll; este cambio lo traslada sin rediseñarlo.

## Goals / Non-Goals

**Goals:** mantener una sola fuente de estado para cliente, carrito y cobro; integrar las tres vistas a la izquierda y mantener el panel de venta a la derecha; conservar las validaciones y servicios actuales.

**Non-Goals:** cambiar RPC, esquema, posting, reglas de crédito/ITBIS, permiso de caja, historial financiero o diseño aprobado; crear una vista de cámara para códigos de barras.

## Decisions

1. **Ruta actual como coordinador.** Mantener `sales.tsx` como propietario de la sesión de venta y sus acciones de confirmar/cancelar. Extraer componentes visuales solo donde reduzca acoplamiento; el cambio de pestaña no desmontará el estado del carrito.
2. **Servicios actuales como autoridad.** El panel transforma el formulario en asignaciones compatibles con `post_sale`, reutiliza el escaneo y `CashControlActions`, y muestra errores de autorización tal como los devuelve la capa de servicio. No se agregan escrituras directas a tablas.
3. **Efectivo separado de cambio.** La asignación de efectivo forma parte del total. El importe entregado calcula cambio en el cliente, pero no altera asignación, saldo, venta ni caja.
4. **Vista de trabajo y scroll.** El catálogo usa su búsqueda/paginación disponible; el historial conserva su consulta actual. El carrito limita su lista visible a tres filas y desplaza solo esa lista. Otras áreas internas usan límites de altura aprobados; el body del POS no recibe scroll en los cuatro viewports objetivo.
5. **Cuadres sin duplicación.** Reutilizar el componente y servicio de caja diarios. La pestaña solo presenta estado, acciones e historial existentes; no cambia su autorización ni su regla de jornada única.
6. **Sin migración.** El esquema de pagos y las sesiones de caja ya cubren los datos requeridos; esta Change se limita a integración visual y de estado.

## Risks / Trade-offs

- [El panel permanente reduce ancho del catálogo] → medir 1280×720 como mínimo y permitir scroll interno/paginación según la maqueta aprobada.
- [Cambio de pestaña podría borrar el carrito] → mantener el estado por encima de las vistas y probar secuencias de navegación.
- [Cobro combinado puede divergir del total recalculado por servidor] → bloquear confirmación si el saldo UI no es cero y mantener validación canónica en PostgreSQL.
- [La incidencia manual de activación de caja puede persistir] → registrar el error sin ampliar permisos; posponer su reparación al QA integrado autorizado.

## Migration Plan

No hay migración. Desplegar el frontend solo después de validar el posting contra el contrato existente. Reversión: volver al frontend anterior; no se cambian datos ni esquema.

## Open Questions

Ninguna que cambie el alcance aprobado. La denegación reportada al habilitar caja se investigará y verificará en la Change de QA integrado, sin rebajar controles.
