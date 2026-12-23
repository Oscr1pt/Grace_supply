# Design

## Decisions

1. Ajustes conserva sus formularios y acciones, presentados en secciones seleccionables accesibles; al navegar entre ellas se conserva el estado no guardado del formulario.
2. Reportes conserva su único origen de datos y el documento imprimible. El modo pantalla usa un presupuesto vertical fijo; los gráficos se compactan y categorías extensas se recorren en páginas sin excluir datos.
3. Inventario usa paginación local de la colección ya cargada, con búsqueda global previa a paginar, límite estable y controles accesibles. Cambiar búsqueda o catálogo vuelve a la primera página.
4. A 1280×720 y mayores no debe crecer el documento de página; diálogos pueden desplazarse internamente. Por debajo del ancho mínimo existente se permite scroll normal.
5. No hay cambio de API, RPC, base de datos ni dependencia.

## Risks

- Ocultar secciones de Ajustes podría perder cambios → mantener el estado del formulario en el componente y no resetearlo al cambiar sección.
- Paginación podría ocultar coincidencias → filtrar la colección completa antes de paginar y mostrar total/intervalo.
- Compactar Reportes podría ocultar categorías → paginar las etiquetas del gráfico y mostrar el índice/total, con sus importes íntegros.
- CSS de impresión podría heredar límites de pantalla → las reglas `print` existentes siguen gobernando el documento y se prueban sin modificar el contenido financiero.
