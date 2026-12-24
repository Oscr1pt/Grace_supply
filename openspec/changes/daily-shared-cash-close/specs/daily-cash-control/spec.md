# daily-cash-control Specification

## Purpose

Controlar la caja física compartida de Grace Supply por jornada local, conservando evidencia financiera y permitiendo apertura, movimientos, conciliación, cierre e historial con autorización de servidor.

## ADDED Requirements

### Requirement: Activación opt-in de caja
El control de caja MUST permanecer desactivado en instalaciones existentes y nuevas hasta que un administrador activo lo habilite. Cuando esté desactivado, los flujos actuales de ventas y créditos MUST conservar su comportamiento.

#### Scenario: Instalación nueva
- **WHEN** se aplica el esquema aditivo de caja
- **THEN** el control queda desactivado y no exige una apertura para continuar usando los flujos existentes.

#### Scenario: Control habilitado por administrador
- **WHEN** un administrador activo habilita el control
- **THEN** las pantallas de caja quedan disponibles y PostgreSQL aplica la exigencia de jornada abierta a las nuevas operaciones relacionadas.

#### Scenario: Usuario no autorizado intenta habilitarlo
- **WHEN** un empleado sin permiso o un usuario anónimo intenta habilitar el control
- **THEN** la configuración permanece intacta y el servidor deniega la operación.

### Requirement: Turnos sucesivos de la caja compartida
La caja física compartida MUST permitir como máximo un turno abierto simultáneamente. Cada turno usa la fecha comercial de `America/Santo_Domingo` y MUST conservar su propio fondo inicial, actor Auth activo y hora de apertura. Solo un administrador activo o un empleado activo con permiso de caja puede abrirlo.

#### Scenario: Abrir la jornada
- **WHEN** un usuario autorizado abre la caja con fondo inicial válido y no hay un turno abierto
- **THEN** queda una sesión compartida abierta con el actor, hora y fondo confirmados por el servidor.

#### Scenario: Intentar una apertura adicional simultánea
- **WHEN** ya existe un turno abierto o se solicitan dos aperturas concurrentes con claves distintas
- **THEN** el servidor conserva un máximo de un turno abierto. Repetir la misma clave devuelve el turno original.

#### Scenario: Abrir otro turno en la misma fecha
- **WHEN** un usuario autorizado abre la caja después del cierre, el mismo día
- **THEN** obtiene un turno nuevo y separado. Sus ventas, movimientos y cierre se vinculan a su propio identificador y el cierre anterior queda intacto.

#### Scenario: Fecha cambia cerca de medianoche UTC
- **WHEN** la hora UTC cae en una fecha distinta de `America/Santo_Domingo`
- **THEN** la apertura se asigna a la fecha comercial local calculada por PostgreSQL.

### Requirement: Autorización y privacidad de caja
Las lecturas y mutaciones de caja MUST comprobar dentro de PostgreSQL que la sesión pertenece a un administrador activo o empleado activo autorizado. Usuarios sin sesión, perfiles inactivos y empleados sin permiso MUST quedar denegados; no hay escritura directa desde REST.

#### Scenario: Acceso de empleado autorizado
- **WHEN** un empleado activo con permiso de caja consulta o gestiona una jornada
- **THEN** recibe solo los datos de caja permitidos y las operaciones se atribuyen a su identidad Auth.

#### Scenario: Acceso no autorizado
- **WHEN** un usuario anónimo, inactivo o empleado sin permiso llama directamente a una RPC o endpoint de caja
- **THEN** el servidor deniega la lectura o mutación sin exponer datos financieros.

#### Scenario: Intento de escritura directa
- **WHEN** un rol de aplicación intenta insertar, modificar o eliminar sesiones, cierres o movimientos por REST
- **THEN** PostgreSQL rechaza la escritura y solo las operaciones autorizadas pueden cambiar el estado.

### Requirement: Movimientos y conciliación por método
La caja MUST registrar entradas y salidas manuales con importe, concepto, método, actor y hora del servidor. El cierre MUST conciliar los movimientos vinculados de ventas, abonos, reversiones y movimientos manuales por el método registrado; ventas a crédito se informan aparte y no se cuentan como dinero recibido.

#### Scenario: Registrar salida por compra de contado
- **WHEN** un usuario autorizado registra una compra pagada con efectivo físico de caja
- **THEN** se registra una salida de caja una sola vez, sin crear ni duplicar un gasto o pago de compra.

#### Scenario: Cerrar con distintos métodos y abonos
- **WHEN** el cierre calcula una jornada con asignaciones de venta y pagos de créditos de clientes o proveedores
- **THEN** presenta importes esperados por su método real, trata cobros de clientes como entrada y pagos a proveedores como salida, y muestra ventas a crédito por separado.

#### Scenario: Anulación sin devolución demostrada
- **WHEN** se anula un documento financiero sin evidencia de una devolución externa
- **THEN** el sistema muestra la anulación vinculada, pero no inventa una devolución ni altera los importes por método; cualquier devolución efectivamente realizada se registra como movimiento saliente con método y concepto.

#### Scenario: Reversión de abono
- **WHEN** un administrador autorizado revierte un abono durante una jornada abierta
- **THEN** el evento conserva el método del abono original y su efecto financiero queda incluido una sola vez en el cierre correspondiente.

### Requirement: Cierre único con diferencias justificadas
El cierre MUST guardar por método los importes esperados, verificados y sus diferencias calculadas por el servidor. Cerrar con diferencia está permitido, pero requiere motivo no vacío; el cierre y sus conteos quedan inmutables y vinculados al actor y la hora del servidor.

#### Scenario: Cierre conciliado
- **WHEN** un usuario autorizado confirma los importes verificados y no hay diferencias
- **THEN** se crea un único cierre con diferencias cero y la jornada pasa a cerrada.

#### Scenario: Cierre con diferencia y motivo
- **WHEN** existe una diferencia y el usuario autorizado introduce un motivo válido
- **THEN** se permite cerrar conservando importes esperados, verificados, diferencias y motivo.

#### Scenario: Diferencia sin motivo
- **WHEN** hay diferencia y el motivo falta o solo contiene espacios
- **THEN** el servidor rechaza el cierre y la jornada permanece abierta.

#### Scenario: Competencia entre cierre y venta
- **WHEN** una venta y el cierre intentan usar la misma sesión concurrentemente
- **THEN** PostgreSQL los serializa; la venta queda completamente incluida antes del cierre o es rechazada después de cerrarse.

### Requirement: Sin ventas fuera de jornada abierta
Con el control habilitado, PostgreSQL MUST aceptar una venta nueva o un pago de crédito solo si existe una jornada local abierta, y MUST vincular el evento a esa sesión en la misma transacción. El comportamiento histórico permanece intacto con el control apagado.

#### Scenario: Venta con jornada abierta
- **WHEN** un empleado autorizado registra una venta con la caja habilitada y la jornada abierta
- **THEN** venta, asignaciones, crédito e inventario se confirman atómicamente y la venta queda vinculada a la sesión.

#### Scenario: Venta sin apertura o después del cierre
- **WHEN** la caja está habilitada y no hay jornada abierta para la fecha local
- **THEN** el servidor rechaza la venta antes de cualquier efecto financiero o de inventario.

#### Scenario: Pago de crédito con jornada abierta
- **WHEN** se registra un abono autorizado con la caja habilitada y una jornada abierta
- **THEN** el pago queda vinculado a la sesión en la misma transacción que actualiza el crédito.

### Requirement: Historial de jornadas paginado
Los usuarios autorizados MUST poder consultar los turnos por período, responsable, estado y resultado. Cada turno ocupa una fila con hora local de apertura. La paginación ordena por fecha, hora de apertura e identificador, y el detalle conserva el cierre original.

#### Scenario: Filtrar historial
- **WHEN** se aplican uno o más filtros a las jornadas
- **THEN** el conteo y las páginas muestran únicamente coincidencias, con estados y diferencias derivados del cierre persistido.

#### Scenario: Período sin jornadas
- **WHEN** no existen jornadas que coincidan con los filtros
- **THEN** la interfaz muestra un estado vacío, no un error ni totales inventados.
