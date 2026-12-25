# Verificación local

- Referencia Grace_Supply_Ajustes_Maqueta.html, opción A. Se conservaron pestañas, distribución de columnas, estilos y controles del sistema. Chromium confirmó las cuatro secciones sin desbordamiento a 1280×720, 1366×768, 1440×900 y 1920×1080.
- 17 pruebas Playwright cubrieron borradores y descarte, estados de guardado, preferencias de ventas y recibos, confirmaciones de caja, impresión de muestras, limpieza de caché y regresiones de recibos y etiquetas.
- PostgreSQL local validó la configuración inicial, permisos de administración y lectura en la vista de ventas. Rechazó desactivar caja con turno abierto. Una prueba de dos conexiones confirmó que desactivar espera mientras una apertura mantiene el bloqueo. Los fixtures del ensayo se revirtieron.
- Auth y PostgREST locales confirmaron acceso con las cuentas sintéticas de administrador y operador. El valor inicial del cliente es ocasional. El flag de caja del stack manual se conservó.
- 19 pruebas unitarias, TypeScript, ESLint focalizado, build de desarrollo, verificación de formato focalizada, OpenSpec strict y git diff --check.
- Migración 20261225163843 aplicada únicamente en entornos locales aislados. Sin publicación ni operaciones sobre Supabase Cloud.
- QA manual del nuevo módulo de Ajustes aprobado por el propietario. El commit queda preparado para preflight.
