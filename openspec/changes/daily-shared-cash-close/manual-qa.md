# QA manual pendiente

Fecha de observación: 2026-12-23
Entorno: Supabase local aislado de Grace Supply, con administrador sintético.

## Incidencia de autorización

Al activar **Control de caja diaria** desde Ajustes, la interfaz mostró «La operación no ha sido autorizada».

- Estado: **PENDIENTE**.
- No se desactivaron ni relajaron RLS, grants, validaciones de perfil activo ni permisos.
- No se usó una clave privilegiada desde el navegador para evitar la denegación.
- El QA manual de apertura, movimientos, cuadre y cierre permanece pendiente hasta investigar y corregir el rechazo en el flujo autorizado.
- Las tareas OpenSpec completadas (15/15) describen implementación y validaciones automatizadas; no implican que este QA manual haya pasado.

## Siguiente verificación manual

Conservar el control desactivado inicialmente. Reproducir el cambio desde Ajustes con un administrador autenticado y revisar la autorización de servidor y el perfil asociado. Solo después de una corrección de autorización aprobada, repetir el flujo de cierres con y sin diferencias en entornos locales aislados.
