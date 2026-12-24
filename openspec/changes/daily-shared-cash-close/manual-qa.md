# QA manual aprobado

- Entorno: Grace Supply QA local con cuentas sintéticas.
- El propietario aprobó el QA manual del POS y los cuadres antes de preparar la publicación.
- La denegación inicial al activar caja se corrigió con el grant de columna de `20261223130000`. El backend verificó que solo un administrador activo puede actualizarla.
- Se verificaron el flujo de ventas, el cobro combinado, la apertura, los movimientos, el cierre y el historial. Los turnos sucesivos y la separación financiera se comprobaron además en PostgreSQL.
- El siguiente paso de publicación es el preflight protegido. No se ejecutaron operaciones remotas durante este cierre.
