# Verificación local

- Ajustes. La migración `20261223130000` concede UPDATE solo para `cash_control_enabled`. La política RLS existente sigue exigiendo un administrador activo. GoTrue y PostgREST reales confirmaron la activación y desactivación por un administrador y la denegación a empleado y anónimo.
- Impresión. El fixture de etiquetas devolvía 404 porque TanStack no servía el HTML de pruebas. Playwright carga el módulo real en una página local. Pasaron siete formatos de etiquetas y seis casos de recibos A4 y 80 mm. El fixture aislado de Reportes también vuelve a cargar. Sus cuatro casos verifican filtros, estados, paginación y detalle completo al imprimir.
- Ventas. Cuatro casos contra GoTrue y PostgREST reales verificaron contado, crédito, pago combinado, idempotencia e ITBIS. PostgreSQL confirmó que RD$40 en efectivo y RD$60 en tarjeta se guardan en la jornada, permiten cerrar sin diferencias y bloquean otra venta sin alterar inventario ni ventas. La captura del pago combinado desde el navegador se reserva para el recorrido manual.
- Cuadres. Playwright autenticado confirmó apertura, movimiento, cierre con diferencia, espera ante un movimiento concurrente e historial persistido. Siete archivos SQL de caja pasaron con rollback. La prueba SQL también comprueba motivo obligatorio e idempotencia.
- Aislamiento. Stack `graceposallocbec162c`, API `http://127.0.0.1:56121`, 44 migraciones locales. Auth y PostgREST respondieron 200 y Edge respondió 401 al usuario inexistente. Con una cuenta sintética válida, el supervisor canceló el worker de username-login. El acceso normal por nombre de usuario queda pendiente. La integración aprobada usa sesiones reales de GoTrue. Quedaron el control de caja desactivado, cero jornadas abiertas y cero perfiles transitorios de las suites verificadas.
- Maquetación. `e23ea77` contiene 20 comprobaciones de ajuste sin scroll de documento en 1280×720, 1366×768, 1440×900 y 1920×1080. Las suites adicionales de Ajustes e Inventario no cerraron todos sus escenarios. CHG-20 exige una política tributaria sin aprobar y la de este stack está aprobada. CHG-13 no completó su paso de inicio de sesión.

## Recorrido manual

1. Abrir [la aplicación de QA](http://127.0.0.1:5182/login) y entrar con la cuenta sintética existente `qa-caja-a`. La página responde HTTP 200. Tras reiniciar solo Edge Runtime, una comprobación con otra cuenta sintética válida devolvió HTTP 502 y eliminó su fixture. Este fallo de acceso bloquea el recorrido manual.
2. En Ajustes → Negocio, habilitar el control de caja. Confirmar que Ventas pide abrir jornada antes de registrar una venta.
3. Abrir la caja con fondo inicial, elegir un producto del catálogo local y comprobar efectivo con cambio, tarjeta, transferencia y crédito para un cliente registrado. Confirmar una venta mixta y verificar el saldo pendiente y el desglose persistido.
4. Registrar una salida manual por una compra en efectivo y confirmar que no crea un segundo gasto ni otra operación de compra.
5. Revisar el cuadre y cerrar la jornada. Verificar que no se pueda registrar otra venta. Para probar la variante del cierre en el navegador, utilizar otro día de QA o un escenario local aislado. El sistema permite un cierre por día.
6. Revisar impresión física A4, 80 mm y lectura de etiquetas con el equipo del cliente cuando esté disponible.

Todas las operaciones de esta verificación apuntaron al entorno local.
