# Spec Delta

## ADDED Requirements

### Requirement: Ajustes accesibles sin scroll de página

La pantalla de Ajustes SHALL mantener todas las secciones y acciones existentes accesibles dentro de una navegación por secciones, conservando el estado de edición al cambiar de sección.

#### Scenario: Cambiar de sección con cambios sin guardar

- **WHEN** el usuario modifica un ajuste y cambia a otra sección
- **THEN** el cambio sigue pendiente y puede guardarse mediante el flujo existente.

### Requirement: Reportes dentro del área visible

Reportes SHALL mantener los filtros, cuatro indicadores, ambos gráficos, resumen e impresión accesibles sin scroll general en los viewports objetivo.

#### Scenario: Muchas categorías de gasto

- **WHEN** el período incluye más categorías que caben en la gráfica compacta
- **THEN** el usuario puede recorrer todas las categorías mediante paginación, sin perder cifras ni alterar la impresión.

#### Scenario: Impresión del reporte

- **WHEN** el usuario imprime un reporte válido
- **THEN** el documento conserva el contenido completo y no los límites de altura de la pantalla.

### Requirement: Inventario paginado

Inventario SHALL filtrar el catálogo completo antes de paginar y SHALL dar acceso a todas las filas y acciones existentes sin scroll de página en viewports objetivo.

#### Scenario: Buscar productos en páginas posteriores

- **WHEN** se busca un SKU o nombre cuyo producto está fuera de la página visible
- **THEN** el filtro lo encuentra y lo muestra, aunque estuviera originalmente en otra página.

#### Scenario: Cambiar catálogo o página

- **WHEN** cambia el filtro o el tamaño disponible de catálogo
- **THEN** el paginador mantiene un índice válido y muestra el total y el intervalo visibles.

#### Scenario: Aprovechar el alto disponible en Inventario

- **WHEN** cambia el espacio útil de la tabla por el tamaño de la ventana o el zoom del navegador
- **THEN** Inventario muestra el máximo de filas completas que caben, mantiene visible la paginación y conserva el acceso al producto de referencia.
- **AND** la tabla ajusta su altura al contenido y el paginador queda inmediatamente debajo, incluso en la última página.

### Requirement: Data-fit responsivo de módulos

Ajustes, Reportes e Inventario SHALL evitar overflow horizontal y scroll general a 1280×720, 1366×768, 1440×900 y 1920×1080; el contenido largo se pagina o abre en diálogos existentes.

#### Scenario: Target viewport fit

- **WHEN** an administrator uses Settings, Reports, and Inventory at 1280x720, 1366x768, 1440x900, or 1920x1080
- **THEN** each module avoids horizontal overflow and document scrolling; long results remain available through pagination.
