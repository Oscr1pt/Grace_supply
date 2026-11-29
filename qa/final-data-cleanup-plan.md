# Grace Supply — Preparación de la limpieza final

Proyecto `qazjfofpfcwopcefupjl`. Estado **PREPARADO, EJECUCIÓN BLOQUEADA POR RESPALDO Y ENSAYO**. El propietario confirmó que todas las filas comerciales actuales son QA. El alcance se aprueba por tablas completas; los conteos son una instantánea que se debe repetir durante la ventana de mantenimiento.

## Inventario

| Tabla o grupo | Total observado |
| --- | ---: |
| `clients` | 135 |
| `suppliers` | 23 |
| `inventory` | 66 |
| `sales` | 1613 |
| `sale_lines` | 2848 |
| `purchases` | 185 |
| `purchase_lines` | 231 |
| `expenses` | 276 |
| `client_credits` | 275 |
| `supplier_credits` | 37 |
| `credit_payments` | 494 |
| `payment_reversals` | 0 |
| `financial_compensations` | 7 |
| `financial_audit_events` | 80 |
| `inventory_tax_classification_audit` | 11 |
| `business_operations` | 80 |
| `provisioning_incidents` | 0 |
| `settings` | 1 |
| `user_profiles` | 5 |
| `auth.users` | 6 |
| `profiles.active_admin` | 1 |
| `profiles.employee` | 4 |

## Procedimiento definitivo

**Recomendación A.** Vaciar las 16 tablas comerciales de la base actual en una sola transacción administrativa, con lista explícita, `RESTRICT` y `CONTINUE IDENTITY`. Los triggers de DELETE por fila no se disparan con TRUNCATE; la operación conserva su definición, sus permisos y las FKs. Es una excepción operativa para retirar exclusivamente datos QA antes de la entrega. Exige ensayo y autorización específica. Se mantienen las secuencias para evitar reutilizar numeración.

**Alternativa B.** Un destino nuevo permite ensayar y revertir el corte manteniendo la base anterior. Requiere trasladar y validar configuración, identidad administrativa, claves, Edge Functions y destino del frontend; añade riesgo de perder referencias y obliga a revisar los guards de publicación. Reservarla si el ensayo demuestra que A no es viable con los privilegios y dependencias disponibles.

### Alcance de vaciado

El catálogo de Cloud devolvió cero FKs entrantes desde otras tablas, cero triggers ON TRUNCATE y cero descendientes para este conjunto. Revalidar tras cualquier cambio de esquema y durante el corte.

```sql
-- Referencia para el ensayo. No ejecutar en Cloud sin autorización y respaldo verificado.
BEGIN;
SET LOCAL lock_timeout = '5s';
TRUNCATE TABLE
  public.payment_reversals, public.financial_compensations,
  public.financial_audit_events, public.inventory_tax_classification_audit,
  public.credit_payments, public.client_credits, public.supplier_credits,
  public.sale_lines, public.purchase_lines, public.sales, public.purchases,
  public.expenses, public.business_operations, public.inventory,
  public.clients, public.suppliers
  CONTINUE IDENTITY RESTRICT;
-- En el primer ensayo, verificar los conteos y el catálogo dentro de la transacción.
ROLLBACK;
```

La vaciada efectiva se hará con el mismo alcance y un commit explícito después de validar. Confirmar en el catálogo ausencia de FKs entrantes desde fuera del conjunto, triggers ON TRUNCATE y tablas descendientes. Si alguno aparece o hay un error de permisos, detenerse sin ampliar la lista. En el clon hacer además un ensayo con commit y comprobar la aplicación desde otra sesión. Excluir `settings`, Auth, perfiles, permisos, incidentes de aprovisionamiento, Storage y el historial de migraciones de la transacción comercial.

### Secuencia de una sola publicación

1. Congelar altas, escrituras y trabajos de fondo. Confirmar el destino, las 16 tablas, los conteos bajo control de concurrencia y la identidad del administrador y las cuentas que se conservan.
2. Obtener un respaldo previo y restaurarlo en un destino aislado compatible. Para un respaldo gestionado, verificar que se puede recuperar en un clon con los componentes requeridos. Para un dump, disponer de roles/extensiones de origen y de privilegios para restaurar propietarios y funciones de Realtime. `--no-owner` por sí solo ya falló. Validar conteos, referencias, configuración, Auth y acceso administrativo. Registrar el punto de recuperación y probar la recuperación antes de autorizar el corte.
3. Ensayar el vaciado y después las migraciones en ese orden. Revisar que el frontend previo admita la base vacía y el nuevo contrato. En producción, repetir la comprobación de alcance, vaciar, cotejar la integridad y confirmar la transacción. Mantener la ventana cerrada.
4. Aplicar únicamente `20261127003306_validate_business_report_anchor_date.sql` y luego `20261128040543_validate_supplier_dominican_documents.sql`, verificando el historial y los grants. Pueden aplicarse antes de publicar frontend: la primera conserva la firma y endurece límites ya exigidos en la UI, la segunda añade validación en escrituras sin reescribir proveedores. Si alguna falla, detener el despliegue.
5. Resolver aparte las bajas de cuentas QA confirmadas, verificando referencias en Auth, negocio, configuración y Storage. Mantener el administrador legítimo y conservar cualquier cuenta cuya clasificación siga abierta. Repetir el preflight del candidato, publicar frontend una vez y verificar despliegue, Login, favicon, módulos sin datos QA, permisos, configuración, RPC y flags. Reabrir escrituras solo después de comprobar el resultado.
6. Antes del commit de limpieza, revertir la transacción ante cualquier discrepancia. Después del commit, mantener la ventana cerrada y usar el respaldo probado si hay pérdida o alcance incorrecto. Una reversión del Worker recupera solo el frontend. Registrar por separado cualquier baja de Auth y verificar su recuperación en el ensayo.

### Clasificación de cuentas sin datos personales

- **Conservar.** El único administrador activo está vinculado a la aprobación tributaria vigente. También figura en 74 operaciones, 74 eventos financieros, siete compensaciones, once auditorías de inventario y siete anulaciones del conjunto comercial QA. Conservar la identidad y la referencia de configuración.
- **Candidatos a confirmar.** Cuatro empleados, dos activos y dos inactivos. Uno de los activos figura en seis operaciones y seis eventos financieros. Los otros tres no tienen referencias en las tablas comprobadas. El rol, la actividad y las referencias comerciales no demuestran por sí solos que la identidad sea exclusivamente QA.
- **Conservar hasta aclarar.** Una cuenta Auth sin perfil y sin referencias en las tablas comprobadas. Confirmar primero su origen y sus dependencias fuera del esquema comercial. Resolver las identidades por UUID en privado al autorizar las bajas.

## Preparación anterior para borrado selectivo

Las secciones siguientes se conservan como referencia histórica para un escenario con datos mixtos. El alcance confirmado por el propietario sustituye el requisito de un manifiesto UUID comercial. Sus indicaciones sobre cuentas, configuración y respaldo siguen siendo aplicables.

### Identificación y conservación

1. Obtener el manifiesto original de la carga QA, sus identificadores de lote, UUID y referencias de operaciones. Contrastar altas manuales de QA con el registro de pruebas y el propietario. Un prefijo, una fecha o el actor sirven como indicios. Un documento de prueba puede haber sido creado por el administrador legítimo.
2. Preparar un manifiesto privado `{"projectRef":"qazjfofpfcwopcefupjl","tables":{}}` con UUID por tabla y una hoja privada de trazabilidad con la evidencia de cada lote. Expandir a líneas, créditos, pagos, compensaciones y auditorías solo cuando la relación con la operación aprobada esté demostrada. Revisar también referencias de entidad, solicitudes, resultados y claves de idempotencia en JSON que no tienen FK. Si una fila conservada depende de una candidata, excluir el grupo o resolverlo con el propietario antes del corte. Revisar saldos y stock de cualquier SKU conservado que haya participado en pruebas.
3. Hay un administrador activo, cuatro perfiles de empleado y seis usuarios Auth para cinco perfiles. Confirmar por UUID en una sesión privada quién es el administrador legítimo, cuáles empleados son QA y qué cuenta carece de perfil. Conservar el administrador, sus permisos y su acceso probado. La ausencia de perfil y el rol de empleado no identifican por sí solos a usuarios de prueba.
4. Conservar `settings`, historial de migraciones, estructura, roles, grants, RLS y los controles de auditoría. Revisar con el propietario nombre comercial, identificación fiscal si corresponde, dirección, teléfono, moneda, parámetros de impresión, alertas de inventario y estado de política tributaria. Establecer valores definitivos mediante los flujos autorizados. Mantener recuperación desactivada y el corte de recibos `2026-11-18T03:18:00.000Z`. Revisar si `settings.tax_policy_approved_by` apunta a una cuenta candidata. Cualquier nueva aprobación debe quedar registrada por el flujo vigente.

## Simulación y procedimiento controlado

1. Ejecutar `node qa/preview-data-cleanup.mjs <manifiesto-privado.json>` y revisar el SQL generado en el proyecto verificado. La consulta de solo lectura informa total, UUID aprobados y UUID encontrados por tabla. Cualquier diferencia exige reconciliar el manifiesto. En ausencia de manifiesto aprobado, el único conteo autorizable es cero; los totales observados no representan filas elegibles.
2. Ensayar sobre un clon desechable con las mismas migraciones y reglas de integridad. Verificar el proyecto mediante la conexión y el historial antes de operar. Congelar escrituras y conciliar operaciones pendientes durante la ventana aprobada. Guardar el conteo previo, el hash del manifiesto y el inventario de FKs, triggers y grants.
3. En el procedimiento de mantenimiento, cargar los UUID aprobados en tablas temporales, bloquear las tablas afectadas contra escrituras concurrentes y repetir la comprobación de cardinalidades en la misma transacción. Aplicar borrados acotados por UUID, exigir el número exacto de filas afectadas por paso y abortar ante una relación entrante no aprobada. El orden es reversos, compensaciones y auditorías financieras y de inventario; pagos; créditos y líneas; ventas, compras y gastos; operaciones; inventario, clientes y proveedores. Confirmar el orden con las FKs vigentes. `business_operations` es padre de auditorías y reversos, y Auth es padre de perfiles, actores, aprobadores y autores de anulaciones.
4. Las protecciones de inmutabilidad y los triggers financieros contra borrado hacen que un DELETE ordinario pueda abortar. Mantener intactas las FKs y los controles. Antes de preparar una ejecución sobre Cloud, se necesita aprobar y ensayar una vía de mantenimiento específica para los triggers que bloqueen el alcance, con comprobación de su estado final, o una reconstrucción del esquema y datos conservados en un destino limpio con corte aprobado. Ante un bloqueo, la transacción revierte. Evitar CASCADE, cambios globales de triggers o eliminación por nombre o fecha. El script entregado ejecuta la simulación; una transacción de borrado lista para Cloud queda condicionada al manifiesto y al ensayo de esa vía.
5. Gestionar las identidades QA mediante Supabase Auth Admin API, en una fase separada después de verificar sus referencias y conservar un administrador funcional. Revisar también propietarios de Storage y otras referencias fuera de public. Revocar las sesiones mediante el flujo autorizado y verificar cada baja. La fase Auth no comparte la transacción SQL; llevar registro por cuenta y detenerse ante un error.

## Respaldo, reversión y verificación

- Antes de cualquier escritura, confirmar un respaldo recuperable que cubra base y Auth, y preservar aparte los objetos de Storage y la configuración necesaria. Registrar fecha, alcance, destino, credenciales mediante el gestor de secretos, responsable y tiempo de recuperación. Verificar la restauración en un clon compatible con extensiones y roles de Supabase. M17-014 sigue pendiente por privilegios de propietario y Realtime; un dump generado por sí solo no acredita recuperación.
- Antes de confirmar, verificar cero UUID sintéticos aprobados, conteos esperados, ausencia de huérfanos mediante las FKs y comprobaciones de referencias lógicas, saldos y stock coherentes, y configuración, grants, RLS y triggers intactos. Comparar explícitamente los UUID y el acceso de las cuentas que se conservan.
- Después del corte, comprobar Login del administrador, navegación, listados, Reportes y estados sin movimientos QA. Registrar el resultado de la limpieza por tabla. Ante un fallo previo al commit, revertir la transacción. Si se detecta después, mantener escrituras congeladas y activar el plan de recuperación ensayado; una restauración global puede sobrescribir operaciones posteriores. Conciliar las bajas Auth por separado.

## ESLint y Prettier

La auditoría global registró 201 errores y 12 advertencias de ESLint y 178 archivos señalados por Prettier. Se comparó el contenido HEAD y actual de los archivos TS, JS y HTML del diff usando las mismas configuraciones. Todos los archivos examinados pasan en el estado actual. La ruta raíz pasó de seis errores de ESLint y Prettier en rojo en HEAD a cero errores y formato correcto. Los otros archivos rastreados examinados ya pasaban en HEAD, y los nuevos examinados también pasan. El alcance de esa comparación es código y fixtures HTML; no equivale a una nueva ejecución global ni cubre SQL o Markdown.
