# Verificación local

## Cierre de QA para publicación

- El propietario aprobó el QA manual del POS y cuadres. El acceso normal de ambas cuentas sintéticas se verificó en Chromium tras poner el frontend y el gateway de QA bajo un mismo origen local.
- Final de automatización: 265 unitarias aprobadas, 7 omitidas por configuración y 11 pruebas Playwright aprobadas. La matriz sin scroll cubrió 1280×720, 1366×768, 1440×900 y 1920×1080. Confirmados TypeScript, lint focalizado y build de desarrollo.
- PostgreSQL: siete archivos de regresión completaron con rollback en un clon local. El clon permitió repetir el caso de dos turnos, pagos mixtos, anulaciones, abonos, autorización y Reportes sin cerrar la caja del QA manual. La prueba anterior de dos conexiones verificó el bloqueo de apertura concurrente en el índice único.
- Gastos: reproducido el rechazo de `business_operations_operation_type_check`. La migración `20261224140000` restaura el tipo de operación, el vínculo de auditoría al gasto y su importe. Un gasto de RD$85.43 aumenta el total mensual una vez, se conserva ante el reintento y deja de contar tras la anulación.
- Impresión: revisadas visualmente las dos páginas de cada PDF A4, para semana sin actividad y mes/año con datos en 16 categorías. Las tarjetas y gráficos permanecen completos, con márgenes y separación propia. El recorrido de Reportes en móvil confirma que las barras se dibujan.
- Publicación: queda pendiente el preflight protegido contra el destino autorizado, la conciliación de su historial de migraciones y su autorización de publicación. Las migraciones nuevas fueron aplicadas exclusivamente a Grace QA.

## Evidencia de implementación previa

- Ajustes. La migración `20261223130000` concede UPDATE solo para `cash_control_enabled`. La política RLS existente sigue exigiendo un administrador activo. GoTrue y PostgREST reales confirmaron la activación y desactivación por un administrador y la denegación a empleado y anónimo.
- Impresión. El fixture de etiquetas devolvía 404 porque TanStack no servía el HTML de pruebas. Playwright carga el módulo real en una página local. Pasaron siete formatos de etiquetas y seis casos de recibos A4 y 80 mm. El fixture aislado de Reportes también vuelve a cargar. Sus cuatro casos verifican filtros, estados, paginación y detalle completo al imprimir.
- Ventas. Cuatro casos contra GoTrue y PostgREST reales verificaron contado, crédito, pago combinado, idempotencia e ITBIS. PostgreSQL confirmó que RD$40 en efectivo y RD$60 en tarjeta se guardan en la jornada, permiten cerrar sin diferencias y bloquean otra venta sin alterar inventario ni ventas. La captura del pago combinado desde el navegador se reserva para el recorrido manual.
- Cuadres. Playwright autenticado confirmó apertura, movimiento, cierre con diferencia, espera ante un movimiento concurrente e historial persistido. Siete archivos SQL de caja pasaron con rollback. La prueba SQL también comprueba motivo obligatorio e idempotencia.
- Aislamiento inicial. Stack `graceposallocbec162c`, API `http://127.0.0.1:56121`. El supervisor de Edge canceló un intento inicial de login. El acceso se recuperó luego de iniciar Edge y servir la aplicación y la API mediante el proxy de origen único de QA. Quedaron cero perfiles transitorios en la integración automatizada.
- Maquetación. `e23ea77` contiene 20 comprobaciones de ajuste sin scroll de documento en 1280×720, 1366×768, 1440×900 y 1920×1080. Las suites adicionales de Ajustes e Inventario no cerraron todos sus escenarios. CHG-20 exige una política tributaria sin aprobar y la de este stack está aprobada. CHG-13 no completó su paso de inicio de sesión.

## Recorrido manual

1. Abrir [la aplicación de QA](http://127.0.0.1:3000/login) y entrar con la cuenta sintética autorizada de administrador u operador.
2. En Ajustes → Negocio, habilitar el control de caja. Confirmar que Ventas pide abrir jornada antes de registrar una venta.
3. Abrir la caja con fondo inicial, elegir un producto del catálogo local y comprobar efectivo con cambio, tarjeta, transferencia y crédito para un cliente registrado. Confirmar una venta mixta y verificar el saldo pendiente y el desglose persistido.
4. Registrar una salida manual por una compra en efectivo y confirmar que no crea un segundo gasto ni otra operación de compra.
5. Revisar el cuadre y cerrar el turno. Verificar que no se pueda registrar otra venta mientras la caja esté cerrada. Abrir un segundo turno el mismo día con un fondo distinto y comprobar que el historial presenta los dos turnos por separado.
6. Revisar impresión física A4, 80 mm y lectura de etiquetas con el equipo del cliente cuando esté disponible.

Todas las operaciones de esta verificación apuntaron al entorno local.
