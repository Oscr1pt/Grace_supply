# Grace Supply — Auditoría final

## Resumen ejecutivo

**NOT READY.** GitHub y el HEAD local coinciden en `40ffb6690171ed80376bc6cb79a24713ce567121`. El candidato incluye cambios locales aún sin versionar y pasó el preflight protegido. La disponibilidad y recuperación de un respaldo previo a las migraciones siguen sin confirmarse.

## Alcance y correcciones

Se revisó el estado del worktree, con 12 archivos rastreados modificados y 13 archivos nuevos antes de este informe, sin eliminaciones ni staging. El diff corresponde a proveedores, Reportes, Login, favicon y harness; también hay formato incidental en la ruta raíz y configuración de Playwright de previsualización. Los archivos de QA, pruebas y fixtures son evidencia de repositorio y deben quedar fuera de los assets públicos. Mantener fuera del candidato el estado ignorado, los resultados de pruebas y cualquier configuración local.

| Corrección | Estado y evidencia |
| --- | --- |
| M03-002 | LISTA en revisión de código y unidad. Clientes y Proveedores usan la fecha de Santo Domingo para inicializar y restablecer abonos. La prueba contempla un instante después de medianoche UTC que aún pertenece al día anterior local. |
| M04-012 | LISTA para preflight de migración. Pruebas focalizadas y evidencia SQL local previa. El documento es opcional y los identificadores genéricos se conservan. |
| M10-011 | LISTA para preflight de migración. Frontend en el HEAD con evidencia manual previa; suite focalizada para límites y contrato de la RPC. |
| Login | LISTA en código y evidencia Playwright previa del componente aislado. Clic, Enter y Espacio conservaron el valor. El botón tiene nombre accesible y la contraseña comienza oculta. |
| Favicon | LISTO. La prueba Playwright previa verificó enlace y respuesta SVG. El build local existente incluye el archivo. |
| Harness QA | LISTO para validar el destino. La prueba de guard pasó y rechazó identidades ajenas. La disponibilidad del stack real sigue sin validar en esta auditoría. |

## Validaciones

- Unidad completa, 249 PASS, 0 FAIL, 6 SKIP. Focalizadas, 31/31 PASS. Guard de PowerShell PASS. TypeScript y `git diff --check` PASS.
- ESLint global salió con código 1, 201 errores y 12 advertencias. Prettier global salió con código 1 y señaló 178 archivos, incluidos archivos fuera del diff. No se aplicó formato automático.
- Inspección del pipeline confirmó que verifica Worker y dominio, pasa por Wrangler dry-run y sale antes del despliegue si falta `--publish`. Los valores exigidos son el proyecto `qazjfofpfcwopcefupjl`, aprovisionamiento activo, recuperación desactivada y corte `2026-11-18T03:18:00.000Z`.
- El guard de credenciales inspeccionó 38 archivos de texto del bundle existente sin lanzar error. El escaneo de patrones de clave privada, clave secreta Supabase y token GitHub no listó coincidencias en los directorios del candidato examinados. La inspección del artefacto existente no certifica la configuración del futuro bundle productivo.
- El reintento del preflight desde PowerShell con acceso autorizado terminó con código 0. Build protegido y postbuild PASS, 30/30 controles, probe de Login compilado 1/1 y Wrangler dry-run PASS. El guard verificó la clave pública oficial, los flags, el corte y la ausencia de credenciales privilegiadas en el nuevo bundle.

## Migraciones y orden

Inventario reproducible con `git ls-files --cached --others --exclude-standard -- supabase/migrations`. La comparación por versión y nombre encontró 36 locales, 34 en el historial de Cloud y ninguna versión exclusiva de Cloud. Las migraciones rastreadas coinciden con la rama remota de Git. El listado Cloud confirma el historial por versión y nombre.

1. `20261127003306_validate_business_report_anchor_date.sql`. Depende de la RPC registrada en `20261125181237`. Reemplaza su definición, conserva `SECURITY INVOKER`, `search_path = pg_catalog`, autorización de administrador activo antes de validar y EXECUTE para authenticated. Rechaza fechas anteriores a 2000 o posteriores al día local con SQLSTATE 22023. No reescribe registros.
2. `20261128040543_validate_supplier_dominican_documents.sql`. Añade función privada y trigger transaccionales sin reescribir registros. Revoca ejecución directa a PUBLIC, anon y authenticated. Valida candidatos dominicanos numéricos de 9 u 11 dígitos solo en altas o cambios de documento; conserva documentos históricos sin cambios y permite identificaciones genéricas. No cambia RLS. Confirmar ausencia de un trigger homónimo antes de aplicar.

## Incidencias y QA

- **Bloqueante de publicación.** Confirmar un respaldo recuperable del destino y acordar la reversión antes de tocar el esquema. El historial Cloud consultado no contiene evidencia de respaldos y esta auditoría no confirmó su disponibilidad.
- **Importantes.** M04-010 sigue BLOCKED. Falta confirmar el comportamiento de la UI de Proveedores ante un fallo de consulta de relaciones antes de eliminar. M17-014 sigue BLOCKED. El clon previo falló por propietario `supabase_admin` y por el privilegio para `log_min_messages` al restaurar una función de Realtime. La prueba requiere instancia aislada con versión, extensiones y roles compatibles, y privilegios para restaurar el dump completo.
- **Menores.** Deuda de ESLint/Prettier y formato incidental en la ruta raíz. Revisar el diff candidato antes de preparar el commit.
- Incorporados como PASS manuales confirmados por el propietario, sin duplicación, M02-012, M03-014, M07-001 y M07-019. Sobre el informe de 23 PASS, 0 FAIL y 20 BLOCKED, el consolidado de esta auditoría queda en **27 PASS, 0 FAIL y 16 BLOCKED**. Los demás casos mantienen su estado anterior. La aceptación previa de riesgo para datos de prueba se limitó a aquella publicación y no sustituye la comprobación de respaldo solicitada aquí.

## Checklist de publicación

- [ ] Completar la limpieza de las 16 tablas comerciales QA en la base actual mediante lista explícita y RESTRICT. Verificar un respaldo restaurado, ensayar el vaciado, confirmar las cuentas a conservar y obtener autorización de ejecución. El catálogo actual no muestra FKs entrantes externas, triggers ON TRUNCATE ni descendientes en el conjunto. Aplicar después las dos migraciones pendientes y publicar frontend una vez. Véase [plan de limpieza](final-data-cleanup-plan.md).
- Los fallos globales de ESLint y Prettier quedan como deuda de mantenimiento. La comparación de los archivos TS, JS y HTML del candidato contra HEAD no detectó regresiones y el pipeline protegido pasó. Atender únicamente un fallo que afecte el candidato o una puerta de publicación efectiva.

- [ ] Preparar y revisar el candidato exacto, incluidos archivos nuevos y ambas migraciones.
- [x] Obtener preflight completo con CLI fijada, clave pública oficial, verificación del bundle, probe compilado y Wrangler dry-run.
- [ ] Confirmar respaldo del proyecto correcto y capacidad de recuperación. Ensayar el restore de QA en un clon con roles y extensiones compatibles, cotejando conteos, relaciones y funciones.
- [ ] Verificar proyecto y pendientes nuevamente. Aplicar únicamente las dos migraciones en el orden anterior. Confirmar historial, definición, grants, trigger y comportamiento antes de desplegar frontend.
- [ ] Registrar SHA y versión del Worker anterior. Si falla frontend, revertir el Worker a esa versión tras comprobar compatibilidad. Si falla una migración, detenerse y evaluar una corrección hacia adelante revisada; restaurar datos solo bajo el procedimiento acordado.

## Verificación posterior

### Cierre de datos previo a la publicación

Cloud registra las 36 migraciones y conserva un único usuario Auth y perfil activo, `CtOscar`, con su aprobación tributaria. Las 16 tablas comerciales se vaciaron en la operación de entrega. Las cinco cuentas QA ya fueron retiradas. El mantenimiento sigue activo durante la publicación. El propietario dispensó la restauración demostrada y el ensayo en clon para este vaciado.

### Bloqueo de mantenimiento instalado

En `qazjfofpfcwopcefupjl` se instalaron 16 triggers de sentencia `grace_delivery_qa_write_guard` en una sola transacción. La transacción verificó el rechazo de INSERT, UPDATE y DELETE sin afectar filas. Una consulta posterior confirmó los 16 triggers en modo ALWAYS. Los triggers financieros existentes se conservaron. El procedimiento de retiro está en [remove-delivery-maintenance.sql](remove-delivery-maintenance.sql) y exige que solo permanezcan el perfil y el usuario Auth de CtOscar con su aprobación intacta. No se ejecutó.

La ejecución se detuvo en la verificación de la ruta de migraciones. La CLI con enlace local no encontró el proyecto y el dry-run con referencia explícita no devolvió un plan verificable. La API de aplicación de migraciones documenta un nombre, pero no permite fijar la versión. No se aplicó SQL de migración, no se vaciaron tablas ni se retiraron perfiles. El bloqueo de las 16 tablas continúa activo.

### Intento de ejecución controlada

El propietario autorizó el vaciado del conjunto comercial y el retiro de cinco cuentas, y aceptó proceder sin restauración demostrada ni ensayo en clon. Supabase confirmó `CtOscar` con la grafía exacta, único administrador activo, con usuario Auth presente y como aprobador de la política tributaria vigente. También confirmó `armando` y `david` activos, `el_loco` y `jose` inactivos, y una única cuenta Auth sin perfil. No se encontraron cuentas adicionales. El historial remoto sigue en 34 versiones y termina en `20261125181237`. El worktree está en `feature/searchable-entity-selectors` con HEAD `40ffb66` y `git diff --check` PASS.

**Ejecución detenida antes de la primera migración.** No se pudo establecer ni verificar una ventana que bloquee todas las escrituras comerciales a través de las etapas separadas. El bloqueo transaccional del vaciado se libera al confirmar y no cubre la baja posterior de cuentas. Tampoco se dispone de un mecanismo administrativo de Auth verificado en esta sesión para ejecutar esas bajas. La dispensa de respaldo y ensayo no es el motivo de la detención. No hubo escrituras, bajas, despliegue ni cambios de permisos.

Comprobar versión activa del Worker, dominio, assets y favicon. Validar Login, recuperación desactivada, fechas de abono, tratamiento de documentos de proveedores y períodos de Reportes. Verificar con roles autorizados los límites de la RPC y la denegación para usuarios sin autorización. Revisar que el bundle use el destino, flags y corte aprobados. Priorizar lecturas y acordar por separado cualquier escritura de prueba.

Auditoría de solo lectura en Cloud y GitHub, con este informe como cambio de la sesión.

### Inventario de migraciones registradas en ambos entornos

- `20261021041426_chg00_new_project_containment.sql`
- `20261021043648_chg00_revoke_public_function_defaults.sql`
- `20261022000000_chg03_versioned_domain_schema.sql`
- `20261022190000_chg04_verified_auth_profiles.sql`
- `20261022191000_chg05_database_authorization.sql`
- `20261022193000_chg04_require_verified_profile_activation.sql`
- `20261022200000_chg05_protected_inventory_fields.sql`
- `20261022200500_chg05_inventory_guard_definer_fix.sql`
- `20261022201000_chg05_profile_identity_select.sql`
- `20261022202000_chg05_stable_ids_for_authorized_inserts.sql`
- `20261022210000_chg04_provisioning_compensation_incidents.sql`
- `20261022220000_chg07_atomic_business_operations.sql`
- `20261022221000_chg07_post_sale_stock_fix.sql`
- `20261022230000_chg08_financial_audit_annulment.sql`
- `20261022231000_chg08_audit_expense_operations.sql`
- `20261024051641_chg12_flexible_product_catalog.sql`
- `20261031120000_chg18_sales_posting_status.sql`
- `20261102182648_chg22_secure_user_creation_editing.sql`
- `20261102230000_chg23_client_identity_validation.sql`
- `20261103031053_chg23_client_identity_function_grants.sql`
- `20261103120000_chg24_inventory_adjustment_reason.sql`
- `20261103133000_chg26_client_identity_required.sql`
- `20261104145551_chg25_approved_sales_tax_policy.sql`
- `20261104160000_chg28_itbis_v1_settings.sql`
- `20261104163000_chg28_conflict_sqlstate_pt409.sql`
- `20261105174946_chg30_product_tax_classification_authorization.sql`
- `20261106090000_chg31_profile_password_flag_grant.sql`
- `20261114155609_chg33_sales_purchases_history.sql`
- `20261115150149_chg34_walk_in_sales.sql`
- `20261115190012_chg35_multi_line_purchases.sql`
- `20261116022551_chg35_manual_mixed_purchase_lines.sql`
- `20261116030729_chg35_manual_name_whitespace_check.sql`
- `20261121154420_client_document_optional.sql`
- `20261125181237_business_reports_readonly_rpc.sql`
