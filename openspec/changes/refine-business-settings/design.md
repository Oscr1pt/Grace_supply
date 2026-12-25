## Context

Grace_Supply_Ajustes_Maqueta.html, opción A. Se conservan componentes, estilos, tokens y permisos de Grace Supply.

## Goals / Non-Goals

Mantener los flujos comerciales y fiscales. Las muestras de impresión no registran operaciones.

## Decisions

- El cliente predeterminado es compartido y se lee mediante la proyección de ventas existente. Inicialmente es ocasional.
- El papel se guarda por navegador, separado de la caché del catálogo. Inicialmente es térmico de 80 mm.
- PostgreSQL conserva el trigger de caja y serializa apertura y desactivación con un bloqueo de la fila de configuración.
- El build muestra el commit disponible y el modo efectivo de Vite.
- Restablecer etiquetas afecta tamaño y barras y conserva la visibilidad del precio.

## Risks / Trade-offs

La preferencia compartida requiere la migración aditiva antes del frontend.

## Migration Plan

Validar solo en un entorno PostgreSQL local aislado.
