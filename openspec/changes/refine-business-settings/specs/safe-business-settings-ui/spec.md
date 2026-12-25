## MODIFIED Requirements

### Requirement: Restablecer requiere confirmación

Las acciones que escriben valores por defecto MUST indicar el alcance y permitir cancelar. Descartar un borrador SHALL recuperar los valores guardados sin escribir.

#### Scenario: Descartar una edición de Negocio

- **WHEN** el administrador descarta
- **THEN** se presentan los últimos valores guardados sin escribir en PostgreSQL.

#### Scenario: Usuario pulsa Restablecer

- **WHEN** el administrador confirma el restablecimiento
- **THEN** se guardan solo las dimensiones y barras predeterminadas.

## ADDED Requirements

### Requirement: Ajustes por secciones

Ajustes SHALL mostrar Negocio, Ventas y caja, Impresión y Sistema, con acciones accesibles en los cuatro viewports objetivo.

#### Scenario: Confirmación de guardado

- **WHEN** se carga, edita o guarda Negocio
- **THEN** la confirmación solo aparece tras guardar, se oculta al editar y Guardar exige cambios pendientes.

### Requirement: Preferencias de ventas y caja

El administrador SHALL poder configurar el tipo inicial de cliente sin sustituir un borrador. El valor inicial SHALL ser ocasional y cambiar el control de caja SHALL requerir confirmación.

#### Scenario: Desactivar caja con turno abierto

- **WHEN** se intenta desactivar el control con un turno abierto, incluso si la apertura es concurrente
- **THEN** PostgreSQL impide la desactivación.

### Requirement: Preferencias y pruebas de impresión

El papel del recibo SHALL persistir por navegador y comenzar en térmico de 80 mm. Las pruebas SHALL utilizar muestras sin registrar ventas.

#### Scenario: Probar impresión y limpiar caché

- **WHEN** se imprime una muestra y se borran las listas temporales
- **THEN** se conservan el papel preferido y los documentos reales.

### Requirement: Identidad de compilación

Sistema SHALL indicar la versión y el entorno reales.

#### Scenario: Consultar información del sistema

- **WHEN** se abre Sistema
- **THEN** se muestran el identificador disponible de la compilación y el entorno efectivo.
