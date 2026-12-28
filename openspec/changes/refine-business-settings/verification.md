# Verificación local

- Referencia Grace_Supply_Ajustes_Maqueta.html, opción A. Se conservaron pestañas, distribución de columnas, estilos y controles del sistema. Chromium confirmó las cuatro secciones sin desbordamiento a 1280×720, 1366×768, 1440×900 y 1920×1080.
- 17 pruebas Playwright cubrieron borradores y descarte, estados de guardado, preferencias de ventas y recibos, confirmaciones de caja, impresión de muestras, limpieza de caché y regresiones de recibos y etiquetas.
- PostgreSQL local validó la configuración inicial, permisos de administración y lectura en la vista de ventas. Rechazó desactivar caja con turno abierto. Una prueba de dos conexiones confirmó que desactivar espera mientras una apertura mantiene el bloqueo. Los fixtures del ensayo se revirtieron.
- Auth y PostgREST locales confirmaron acceso con las cuentas sintéticas de administrador y operador. El valor inicial del cliente es ocasional. El flag de caja del stack manual se conservó.
- 19 pruebas unitarias, TypeScript, ESLint focalizado, build de desarrollo, verificación de formato focalizada, OpenSpec strict y git diff --check.
- Migración 20261225163843 aplicada únicamente en entornos locales aislados. Sin publicación ni operaciones sobre Supabase Cloud.
- QA manual del nuevo módulo de Ajustes aprobado por el propietario. El commit queda preparado para preflight.
## Validación de impresión térmica y vista previa

- El propietario aprobó el QA manual y autorizó publicar el formato fijo de 80 × 210 mm, la preferencia por navegador y los ajustes del modal. La prueba física con Rongta confirmó la mejora del formato fijo.
- Chromium verificó el modal a 320, 390 y 1280 px. El pie mantiene Papel a la izquierda y Cerrar e Imprimir a la derecha, en una fila en escritorio. Los recibos largos conservan el desplazamiento vertical.
- Los PDF de 1, 5 y 50 productos verificaron dimensiones, paginación y contenido en A4, térmico automático y térmico fijo. Sin cambios de lógica financiera ni migraciones.
