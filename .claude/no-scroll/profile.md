# Perfil sin scroll de Grace Supply

## Plataforma
- Web React + TypeScript, TanStack Router y Tailwind CSS v4.

## Estilos y servidor
- Punto de entrada: `src/styles.css`, cargado por la entrada principal de la aplicación.
- Tubería: Vite compila Tailwind CSS v4.
- Servidor local: `npm run dev -- --host 127.0.0.1 --port 5174`.
- Tokens: variables CSS en `src/styles.css`; tema oscuro mediante `.dark`.
- Tipografías: Cormorant Garamond para encabezados y Inter para interfaz; Lucide para iconos.
- Componentes: `src/components/ui`, `PageHeader`, `StatCard`, `SearchableEntitySelect`.

## Armazón
- Layout real: `src/routes/_app.tsx` y `src/components/AppSidebar.tsx`.
- Contenedor: `main > div`, `max-w-7xl`, padding `px-4 sm:px-6 lg:px-8` y `py-6 sm:py-8 lg:py-10`.
- La barra lateral es fija/sticky en escritorio y la cabecera de página usa `PageHeader`.

## Viewports objetivo
- 1280×720, 1366×768, 1440×900 y 1920×1080.
- Bajo el ancho mínimo cómodo existente se permite scroll normal.

## Presupuesto vertical y reglas
- El presupuesto mínimo es 720 px menos el espacio de contenido vertical del layout. Los módulos de esta Change ajustan su composición al presupuesto, no el armazón global.
- Datos extensos se paginan antes de recurrir al scroll de página. Los diálogos existentes pueden desplazarse internamente.
- No alterar paleta, tipografía, radios, permisos ni textos fijados por specs.

## Piezas reutilizables
| Pieza | Ruta | Uso |
|---|---|---|
| PageHeader | `src/components/PageHeader.tsx` | Título y acciones |
| Button/Input/Select | `src/components/ui` | Controles consistentes |
| StatCard | `src/components/PageHeader.tsx` | Indicadores |
| ReportsDashboard | `src/components/reports/ReportsDashboard.tsx` | Métricas y gráficos |

## Lecciones
- La pantalla POS ya usa scroll interno y límite de tres líneas; no reutilizar sus selectores globales de CSS para los demás módulos.
- Esta Change no crea maquetas por instrucción explícita; data-fit se verificará directamente en Chromium.
