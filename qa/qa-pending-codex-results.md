# Grace Supply — QA pendiente

Fecha de ejecución: 2026-11-28\
Worktree: `feature/searchable-entity-selectors`\
HEAD base: `40ffb6690171ed80376bc6cb79a24713ce567121`

## Resumen

- **PASS: 22** — M04-012, M05-009, M05-010, M08-010, M08-011, M08-014, M08-016, M10-015, M11-017, M14-004–M14-010, M14-013, M16-013, M17-006–M17-008 y M17-012.
- **FAIL: 1** — M17-009 detectó un harness de QA con destino Docker local fijo a otro proyecto; no se ejecutó ninguna acción destructiva con ese script.
- **BLOCKED: 20** — quedan recorridos de UI/autenticación y límites de restauración aún no ejecutados.

Las suites unitarias no se consideran sustituto de pruebas autenticadas o de persistencia. M04-012 tiene evidencia de formulario y PostgreSQL real local; M10-015 cuenta con la prueba SQL de la RPC que comprueba que una venta anulada y su ITBIS se excluyen. Esta tanda añadió pruebas reales locales de Auth/PostgREST y persistencia para varios casos. La suite financiera existente completó sus 23 cuerpos de prueba, pero falló en `after` al intentar ejecutar Docker exec; por eso el cierre de limpieza del stack local queda incierto, aunque las aserciones correspondientes se registran individualmente. No se consultó ni modificó producción.

## Casos

| ID | Estado | Evidencia/prueba ejecutada | Entorno | Observaciones |
|---|---|---|---|---|
| M02-012 | BLOCKED | No se ejecutó el flujo de fallo de historial y eliminación | Requiere app autenticada y backend aislado | No se verificó bloqueo de borrado ante fallo real de consulta. |
| M02-013 | BLOCKED | Sin prueba de guardado fallido y reconciliación de persistencia | Requiere app autenticada y backend aislado | La suite unitaria general no demuestra persistencia. |
| M03-014 | BLOCKED | Sin cierre/reinicio de sesión con lectura de crédito persistida | Requiere Auth y DB aislados | No se usaron cuentas reales ni producción. |
| M04-010 | BLOCKED | No se simuló fallo de consulta de relaciones antes de borrar proveedor | Requiere integración de UI y backend | Se mantiene el estado sin inferir seguridad por mocks. |
| M04-012 | PASS | `credit-workflows.test.mjs` (vacío, RNC/cédula válidos e inválidos, genéricos); prueba del campo accesible; `supplier_document_validation.sql` ejecutada en PostgreSQL local dentro de transacción con `ROLLBACK` | Unitario + PostgreSQL local aislado | La migración `20261128040543_validate_supplier_dominican_documents.sql` valida checksum únicamente para candidatos numéricos de 9/11 dígitos. No se aplicó en Cloud. |
| M05-009 | PASS | Auth/PostgREST local: pago de crédito de proveedor vinculado a compra anulada rechazado; se verificó que no se persistió pago | Stack local aislado `gracechg39docs20261121` | Fixture sintético limpiado por el harness P0. |
| M05-010 | PASS | RPC `post_purchase` llamada con sesión de empleado fue denegada por PostgreSQL | Stack local aislado `gracechg39docs20261121` | Empleado sintético con permiso mínimo válido; fixture limpiado. |
| M06-016 | BLOCKED | La suite unitaria corrió, pero no se ejecutó el conjunto de límites/inventario pedido de extremo a extremo | Requiere datos QA aislados | No afirmar persistencia ni enforcement del servidor. |
| M07-001 | BLOCKED | La suite financiera autenticada ejecutó una venta de contado a cliente registrado y verificó UUID/snapshot e historial persistidos | Auth/PostgREST/PostgreSQL local aislado | No comprobó en este caso el render del recibo ni el delta exacto de stock; cobertura parcial. |
| M07-019 | BLOCKED | Sin caso integrado de centavos y clasificaciones tributarias para esta revisión | Requiere DB aislada | Sin cambios en cálculos. |
| M07-020 | BLOCKED | No se verificó asignación de una venta persistida alrededor de medianoche | Requiere DB aislada | Las pruebas generales no sustituyen este caso integrado. |
| M08-010 | PASS | Auth/PostgREST local: anulación de compra revirtió stock y anuló crédito proveedor; verificado en persistencia | Stack local aislado `gracechg39docs20261121` | Harness P0 limpió sus fixtures. La suite integral adicional tuvo problema de teardown, ver abajo. |
| M08-011 | PASS | Intentos HTTP/RPC de compras sin líneas o con costos inválidos rechazados; no quedó compra ni cambio de stock | Stack local aislado `gracechg39docs20261121` | Evidencia de persistencia y rechazo atómico; fixtures limpiados. |
| M08-014 | PASS | Compra a crédito con fecha de vencimiento inválida rechazada por el servidor; no persistió compra | Stack local aislado `gracechg39docs20261121` | Fixtures limpiados. |
| M08-016 | PASS | Prueba de integración real de respuesta perdida/reconciliación tras `post_purchase`; assertion body PASS | Suite `tests/business.integration.test.mjs`, PostgreSQL/Auth/PostgREST locales | La suite falló después en `after` por HTTP 500 de Docker exec; limpieza global no confirmada. |
| M09-011 | BLOCKED | La suite autenticada creó y reintentó el mismo gasto y verificó una sola fila; no simuló respuesta perdida/timeout desde la UI | Auth/PostgREST/PostgreSQL local aislado | Persistencia e idempotencia comprobadas; falta el escenario de conciliación del frontend. |
| M10-015 | PASS | `business_reports_rpc.sql` pasó localmente (exit 0, rollback); aserciones existentes excluyen ventas anuladas de ventas e ITBIS | PostgreSQL local aislado | Las compras y gastos anulados también se cubrieron previamente; no se repitió esa validación. |
| M10-017 | BLOCKED | La fixture visual existente contiene 16 categorías; la evidencia previa de Playwright verificó 16 barras y ausencia de overflow móvil. La ejecución repetida hoy no cargó la fixture (ruta 404) | Fixture sintética de Reportes; no DB | La evidencia visual no comprueba los importes exactos de cada categoría para un fixture de estrés; caso incompleto. |
| M11-017 | PASS | Playwright real de UI/Vite: con `VITE_ACCOUNT_RECOVERY_ENABLED=false`, Login oculta el enlace y `/recover` muestra aviso deshabilitado sin formulario; con `true`, Login enlaza a `/recover` y aparece el formulario | Vite local; requests de Auth interceptados como sesión no autenticada; sin escrituras | Confirma la UI condicionada al flag, no el envío real de correo/Edge Function. |
| M11-018 | BLOCKED | Sin lista de cinco empleados revisada en móvil | Requiere sesión admin y fixture | No se accedió a usuarios reales. |
| M13-009 | BLOCKED | Sin timeout/fallo HTTP real de `username-login` durante autenticación | Requiere Auth/Edge Runtime local | No se alteró el flujo de autenticación. |
| M13-015 | BLOCKED | Sin expiración/renovación JWT concurrente con lectura protegida | Requiere Auth/PostgREST local | La suite general no constituye evidencia de este escenario completo. |
| M14-004 | PASS | `npm.cmd run build:dev` generó `.output/public/assets`; escáner sobre 37 assets JS encontró 0 marcadores de clave privada/secretos y 0 JWT con rol `service_role` | Bundle cliente local de desarrollo | No equivale a inspección del bundle productivo publicado; no se mostraron valores sensibles. |
| M14-005 | PASS | REST autenticado intentó mutar inventario sin permiso; servidor denegó/no cambió el registro | Stack local aislado `gracechg39docs20261121` | Fixtures limpiados. |
| M14-006 | PASS | Intento directo REST de actualizar `inventory.quantity`; cantidad permaneció inalterada | Stack local aislado `gracechg39docs20261121` | Sin cambio persistente; fixtures limpiados. |
| M14-007 | PASS | Modificar `user_metadata` del usuario sintético no le concedió acceso a RPC reservada para admin | Auth/PostgREST local | Autorización de DB comprobada; credenciales sintéticas limpiadas. |
| M14-008 | PASS | Perfil admin desactivado durante sesión/token todavía vigente; RPC de Reportes denegada | Auth/PostgREST local | Revalidación server-side efectiva; fixture limpiado. |
| M14-009 | PASS | Rol empleado sin permiso de ventas no obtuvo filas de ventas (denegación o resultado vacío según RLS) | Auth/PostgREST local | No se expusieron filas ajenas. Cobertura acotada a la operación comprobada; no es matriz completa de sucursales. |
| M14-010 | PASS | RPC financiera y RPC de Reportes invocadas sin autenticación fueron denegadas | PostgREST local | Las llamadas anónimas no devolvieron información. Fixtures limpiados. |
| M14-011 | BLOCKED | Sin guardar y renderizar fixture HTML/JS inocuo | Requiere flujo de escritura y UI | No se persistió texto de prueba. |
| M14-012 | BLOCKED | Sin cambio de permisos con varias sesiones abiertas | Requiere Auth local y sesiones paralelas | No se alteraron permisos. |
| M14-013 | PASS | Se revocó permiso antes de invocar `post_purchase`; el servidor denegó la operación y no persistió compra | Auth/PostgREST local | Fixture limpiado. |
| M14-014 | BLOCKED | `node --test tests/team-auth-usability.test.mjs tests/chg31-employee-provisioning.test.mjs`: 23/23 PASS para mensajes seguros de permisos/transporte. La simulación UI 403/500 no se ejecutó porque la ruta de fixture respondió 404 | Unitario; Playwright no cargó el fixture | Falta comprobar en pantallas que 403/500 no filtren SQL, tokens ni detalles internos. |
| M15-007 | BLOCKED | Evidencia previa de `reports-visual.spec.mjs` cubre deshabilitar impresión en carga/error/denegación de reportes. Hoy no pudo repetirse: fixture devolvió 404. La impresión sin venta seleccionada no se cubrió | Fixture visual sintética, sin sesión/persistencia | Cobertura parcial; falta caso real de venta sin documento seleccionado. |
| M15-008 | BLOCKED | Sin fallo de carga de líneas de recibo | Requiere Playwright/backend aislado | No se imprimió un recibo incompleto. |
| M16-013 | PASS | Playwright en Login de escritorio abortó las solicitudes de imágenes; ambas imágenes del logo quedaron sin recurso y siguieron visibles los campos Usuario/Contraseña, el botón de acceso y el encabezado, sin errores JavaScript | Vite local; fallo de imagen simulado por interceptor | Cobertura limitada al Login; no se simuló falta de imágenes en todos los módulos. |
| M17-006 | PASS | Misma clave idempotente repetida mediante operación real; una compra y un solo incremento de stock persistidos | Auth/PostgREST local | Fixture limpiado. |
| M17-007 | PASS | Integración real inyectó fallos intermedios en `post_sale` y `post_purchase`; transacciones revirtieron efectos parciales | `tests/business.integration.test.mjs`, stack local | Los 23 tests terminaron PASS. El teardown dejó residuos sintéticos; se retiraron al reconstruir sólo la base QA y verificar conteos en cero. |
| M17-008 | PASS | Pruebas reales de pérdida de respuesta posterior a commit y conciliación/reintento sin duplicación | `tests/business.integration.test.mjs`, stack local | Suite 23/23 PASS; residuos posteriores fueron retirados con reset local autorizado y se comprobó baseline limpio. |
| M17-009 | PASS | `tests/grace-qa-target-guard.test.ps1` PASS: rechazo de contenedor, labels, URL y workdir simulados incorrectos; ambos wrappers usan `status --workdir` y no fijan contenedores ajenos. Ejecución real del harness falló de forma segura en el preflight de Supabase CLI antes de cualquier test/operación | Pruebas de guard + Grace QA aislado | Se validó la protección del harness; la ejecución funcional queda bloqueada por la inestabilidad actual de Docker/CLI.
| M17-012 | PASS | Pruebas de integración reales cubrieron demoras/timeout, concurrencia y reintento idempotente sin duplicación | `tests/business.integration.test.mjs`, stack local | No es benchmark cuantitativo. Suite 23/23 PASS; luego se reconstruyó sólo la DB QA para asegurar limpieza. |
| M17-013 | BLOCKED | Sin comparación integrada de fechas entre Dashboard, Gastos y Reportes | Unit tests generales ejecutados, pero no cubren el recorrido conjunto | Se conserva pendiente de QA por módulo. |
| M17-014 | BLOCKED | `pg_dump` local creó un respaldo; `pg_restore` a una base hermana falló al recrear funciones de Realtime (`SET log_min_messages` requiere privilegios no disponibles); un primer intento también requirió asumir `supabase_admin` | PostgreSQL dedicado QA; base temporal dentro del mismo contenedor | No se alteró el origen. Se retiraron la base temporal incompleta y el dump. Falta un clon de restauración que preserve privilegios de extensiones/Realtime. |

## M04-012 — Implementación

- `validatePartyForm` conserva el identificador opcional.
- Cuando el valor normalizado contiene exactamente 9 u 11 dígitos, verifica el checksum dominicano de RNC/cédula. Documentos alfanuméricos y números de otras longitudes se conservan como IDs genéricos, según la decisión del propietario.
- El formulario de Proveedores muestra el error junto al campo, con `aria-invalid`/`aria-describedby`, y detiene el guardado cuando la validación falla.
- La migración nueva agrega un trigger forward-only de validación; no modifica datos históricos, RLS, permisos, ni checks/índices existentes. Solo inspecciona documentos al insertar o cambiar el campo; otras ediciones de filas antiguas no quedan bloqueadas.
- Prueba SQL local pasó dentro de una transacción con `ROLLBACK`. Cloud no fue tocado.

Archivos M04-012:

- `src/lib/creditWorkflows.js`
- `src/lib/creditWorkflows.d.ts`
- `src/routes/_app/suppliers.tsx`
- `tests/credit-workflows.test.mjs`
- `tests/supplier-document-validation.test.mjs`
- `supabase/migrations/20261128040543_validate_supplier_dominican_documents.sql`
- `supabase/tests/supplier_document_validation.sql`

## Validaciones ejecutadas

- `npm test`: 255 tests; 249 PASS, 0 FAIL, 6 SKIP.
- Pruebas focalizadas de validación de proveedores: 15/15 PASS.
- PostgreSQL local: prueba SQL de trigger 1/1 PASS con rollback; prueba RPC de Reportes 1/1 PASS con rollback.
- Playwright en Vite de fixtures: Reportes y selectores 6/6 PASS; la prueba Dashboard `/login` también pasó en el servidor de app real. Los intentos contra el servidor equivocado dieron 404 por ser harness Nitro sin fixtures, y contra Vite fixtures el Dashboard `/login` no existe; no son fallos de producto.
- TypeScript: PASS.
- ESLint focalizado: PASS.
- Prettier en archivos JS/TS modificados: PASS. Los archivos SQL no se enviaron a Prettier porque no hay parser configurado.
- Build de desarrollo: PASS (ejecutado después de los cambios de implementación; solo se añadieron luego aserciones de prueba).
- `git diff --check`: PASS.
- No se repitieron diagnósticos ni se iniciaron servicios Docker adicionales. El último dato disponible indicaba aproximadamente 0.94 GB de RAM libre; para no comprometer los stacks compartidos, no se inició otra pila HTTP completa.

Los seis `SKIP` informados por Node corresponden a pruebas de integración condicionadas a servicios o configuración local. No son fallos, pero tampoco aportan PASS para los recorridos integrados bloqueados de esta tanda; requieren habilitar el entorno QA aislado correspondiente.

## Estado del entorno y restricciones

- No se creó, guardó, borró ni modificó ningún dato de producción.
- No se aplicaron migraciones en Supabase Cloud ni se desplegó Cloudflare.
- No hubo commits ni push.
- No se modificó el checkout principal ni se limpiaron recursos Docker compartidos.
- Se conservaron cambios preexistentes de M10-011 en `supabase/tests/business_reports_rpc.sql`, `tests/business-reports-contract.test.mjs`, `tests/chg10-readiness.test.mjs` y `supabase/migrations/20261127003306_validate_business_report_anchor_date.sql`.

## Ejecución integrada de esta tanda — 2026-11-28

Se reutilizó el stack temporal local `gracechg39docs20261121` (API loopback `127.0.0.1:62001`, PostgreSQL local en el puerto 62002). No se creó una pila nueva ni se ejecutaron comandos de limpieza global. El primer smoke test realizó un `post_purchase` real autenticado, leyó de vuelta compra/línea/stock y limpió completamente los fixtures que creó.

Un harness P0 separado ejercitó autorización, mutaciones REST y controles de compras/anulaciones con Auth y PostgREST reales. Sus 11 grupos terminaron PASS y sus fixtures sintéticos se limpiaron. La primera preparación de un usuario empleado fue rechazada por un CHECK de perfil porque el fixture tenía permisos vacíos; se corrigió el fixture usando el permiso mínimo `dashboard` y no se cambió código del producto.

Después se ejecutó la suite existente `tests/business.integration.test.mjs`: los 23 cuerpos de prueba pasaron. Sin embargo, el hook `after` falló al invocar Docker exec para retirar triggers y fixtures: Docker Engine devolvió HTTP 500 en `/containers/supabase_db_gracechg39docs20261121/exec`. El wrapper de verificación tampoco pudo confirmar la restauración de configuración ni los conteos antes de que la API local dejara de responder. Por ello el resultado global de esa suite es **BLOCKED por teardown**, aunque los cuerpos correspondientes a M08-016, M17-007, M17-008 y M17-012 pasaron. El estado final de datos/configuración del stack tras ese fallo es **incierto**; no se volvió a ejecutar sobre él ninguna prueba ni limpieza.

No se cambió código de aplicación ni migraciones en esta tanda. Se eliminó únicamente el wrapper temporal de ejecución que quedó interrumpido. Los archivos temporales de las pruebas previas ya no están presentes.

## Errores y bloqueos que requieren atención

- **Infraestructura local:** Docker exec falló con HTTP 500 durante `after`; la limpieza de los fixtures/triggers de `business.integration.test.mjs` y la restauración de ciertos ajustes locales no pudieron confirmarse. No se afirma limpieza completa de ese stack. Antes de reutilizarlo, verificar su estado con un procedimiento de recuperación autorizado; no ejecutar resets ni borrar volúmenes automáticamente.
- **Defecto funcional:** no se confirmó un defecto nuevo. La preparación inválida del fixture de empleado fue corregida en el harness, sin cambios de producto.
- **Alcance de QA:** los casos que siguen BLOCKED requieren los recorridos específicos indicados abajo; no se sustituyeron por mocks ni por resultados unitarios.

## Casos que siguen necesitando validación adicional o intervención manual

Siguen BLOCKED (20): **M02-012, M02-013, M03-014, M04-010, M06-016, M07-001, M07-019, M07-020, M09-011, M10-017, M11-018, M13-009, M13-015, M14-011, M14-012, M14-014, M15-007, M15-008, M17-013 y M17-014.**

Las pruebas pendientes de UI/autenticación que requieren revisión manual o Playwright con usuario sintético son M02-012/013, M03-014, M04-010, M07-001/019/020, M09-011, M11-018, M13-009/015, M14-011/012/014 y M15-007/008. M06-016 y M10-017 requieren fixtures aislados de límites/estrés; M14-004 tiene inspección PASS del bundle local de desarrollo, aunque no del artefacto productivo; M17-009 quedó como FAIL de harness por destino local incorrecto, sin ejecutar rutina destructiva; M17-013 requiere comparación integrada por módulo; M17-014 requiere resolver privilegios para restaurar el dump en un clon desechable.

**Dictamen QA actual: BLOQUEADO para cerrar el QA integral.** Estado actualizado: **22 PASS, 1 FAIL (harness M17-009), 20 BLOCKED**. El stack local está reconstruido y limpio, pero quedan recorridos de UI autenticada y un clon de restauración compatible con los roles de Supabase. No se tocó producción.

## Continuación QA — 2026-11-28, reconstrucción local

- Se verificó Docker Desktop 29.9.2 y la propiedad exclusiva del contenedor/volumen `gracechg39docs20261121` mediante labels. PostgreSQL estaba `healthy`; Auth, PostgREST y Kong respondieron HTTP 200 en rutas loopback. Edge Runtime continúa `Exited (255)`, por lo que no se afirma que el flujo `username-login` esté disponible.
- `supabase db reset --local --no-seed --workdir C:\Users\oscar\AppData\Local\Temp\gracechg39docs20261121 --yes` reconstruyó únicamente esa base con 36 migraciones hasta `20261128040543`. La inspección posterior confirmó 0 triggers/funciones `chg18/chg08` de prueba, 0 perfiles/productos/relaciones `CHG07` y ninguna base de restauración temporal pendiente.
- `node --test tests/business.integration.test.mjs`: **23/23 PASS**, incluido Auth local real, operaciones financieras, concurrencia, anulaciones, fallos intermedios e idempotencia. El hook terminó con código 0, aunque dejó un perfil administrador sintético y una línea de compra huérfana; se descartó ese estado reconstruyendo sólo la DB QA y se verificó baseline limpio. El teardown de la suite no es autónomamente suficiente.
- M07-001: cobertura parcial nueva. Se persistió una venta de contado a cliente registrado y se verificaron UUID, snapshot e historial; falta en ese caso confirmar render del recibo y delta exacto de stock, por eso continúa BLOCKED.
- M09-011: cobertura parcial nueva. `post_expense` repetido devolvió el mismo resultado y persistió una fila; no se probó timeout/respuesta perdida desde la UI, por eso continúa BLOCKED.
- M14-004: `npm.cmd run build:dev` pasó. El escáner examinó 37 assets JS: 0 marcadores de claves privadas/secretas y 0 JWT `service_role`. Es evidencia del bundle local de desarrollo, no del artefacto productivo publicado.
- M17-009: **FAIL de harness** identificado por revisión estática. `scripts/test-business-local.ps1` ejecuta `supabase status` sin `--workdir` y fija `LOCAL_SUPABASE_CONTAINER='supabase_db_jewel-sales-hub'`. No se invocó el script ni se dirigió ninguna acción destructiva allí; no se modificó el harness. Requiere corrección antes de usarlo.
- M17-014: **BLOCKED**. Se creó dump local; restaurar a una base hermana falló porque `pg_restore` no pudo asignar propietario `supabase_admin`, y con `--no-owner` falló al crear función de Realtime que fija `log_min_messages` sin privilegio disponible. La base incompleta y el dump se retiraron; origen intacto. No se harán más intentos improvisados.
- El reset del CLI informó que detuvo auxiliares excluidos del proyecto; PostgreSQL/Auth/REST/Kong permanecieron saludables. Edge Runtime sigue detenido. Ningún otro stack fue modificado.
- Validaciones: `npm.cmd test` **249 PASS / 0 FAIL / 6 SKIP**; `tsc --noEmit` PASS; ESLint focalizado M04-012 PASS; `build:dev` PASS; escaneo del bundle PASS. Los 6 SKIP son suites condicionadas a servicios o flags y no sustituyen los recorridos pendientes.
- No se cambió Supabase Cloud ni producción; sin commit, push o despliegue. Se preservaron M03-002, M04-012, M10-011 y el resto de cambios existentes.

## Seguimiento adicional — revisión segura del entorno y pruebas independientes

- Docker CLI local: cliente y Engine Docker Desktop 29.9.2 responden ahora. El `docker ps` focalizado tardó aproximadamente 17 s, pero enumeró el stack. PostgreSQL `supabase_db_gracechg39docs20261121` está `running/healthy`, vinculado al proyecto temporal `gracechg39docs20261121`, workdir `C:\Users\oscar\AppData\Local\Temp\gracechg39docs20261121` y volumen dedicado `supabase_db_gracechg39docs20261121`. Auth y Kong aparecen healthy; PostgREST está Up; Edge Runtime permanece `Exited (255)`. Auth `/auth/v1/health` y PostgREST `/rest/v1/` devolvieron HTTP 200. No se reinició ni modificó Docker.
- Teardown anterior: la inspección SQL de solo lectura confirmó residuos: triggers `chg18_test_fail_supplier_credit`, `chg18_test_fail_sale_line`, `chg18_test_fail_credit_update`, `chg18_test_fail_inventory_adjustment` y función `chg18_test_injected_business_failure`; 3 perfiles `chg07-*`, 1 cliente `CHG07 client`, 1 proveedor `CHG07 supplier`, 3 productos `CHG07-*` y 5 compras `CHG07-*`. `settings` aún muestra `tax_policy_approved=true`, estado `approved`, versión `chg25-test-fixture`, y cálculo de ITBIS desactivado. Como la suite falló antes de su limpieza y no se conserva la instantánea original completa de `settings`, no se limpiaron fixtures ni se restauraron ajustes. La base queda marcada como contaminada y no apta para otra suite financiera hasta recuperación autorizada.
- Playwright focalizado de Reportes: una ejecución de `npm run test:browser -- tests/browser/reports-visual.spec.mjs` produjo 4/4 fallos de harness, todos porque `http://127.0.0.1:5174/tests/fixtures/reports-preview.html` resolvió a la página 404 de TanStack (`Page not found`). No se montó la fixture ni se alcanzaron sus aserciones; no se clasifica como FAIL del producto ni como PASS. No se repitió.
- M14-014: los tests unitarios indicados en la tabla pasaron 23/23. Aportan evidencia sobre los mensajes/helper, pero no reemplazan la comprobación visual coordinada solicitada.
- M11-017 y M16-013: Playwright focalizado contra Vite local pasó 2/2 con recuperación deshabilitada y logo ausente; otro run pasó 1/1 con recuperación habilitada. La verificación no hizo login ni envió solicitudes reales de recuperación. El spec temporal se retiró al finalizar.
- En ese punto histórico todavía no se había generado un bundle; posteriormente M14-004 pasó con escaneo de `.output/public/assets` de desarrollo, no producción. Tampoco se ejecutaron las pruebas de recuperación, directorio móvil de empleados, HTML almacenado o recibos incompletos indicadas arriba.
- En ese punto Docker mostraba residuos confirmados y la base no era reutilizable. Posteriormente se reconstruyó sólo el PostgreSQL QA, se completó una ejecución 23/23 y se verificó un baseline limpio tras el reset autorizado; el teardown autónomo sigue dejando dos residuos como consta en la sección de continuación.
## Continuación — 2026-11-28, protección del harness y diagnóstico de Edge

- **M17-009 — PASS (protección del harness).** Se añadieron `scripts/grace-qa-target-guard.ps1` y `tests/grace-qa-target-guard.test.ps1`. La prueba simuló y rechazó un nombre de contenedor incorrecto, labels de otro proyecto, una URL no loopback y un workdir con identidad ajena. También comprobó que `scripts/test-business-local.ps1` y `scripts/test-browser-local.ps1` consultan `supabase status` con `--workdir` explícito y ya no contienen una referencia fija a `supabase_db_jewel-sales-hub`. La prueba focalizada terminó PASS. Al intentar el harness de negocio con el workdir Grace explícito, `supabase status` devolvió exit 1 y el script abortó antes de enumerar/inspeccionar contenedores o ejecutar tests; no se dirigió ninguna acción a Jewel Sales Hub. La ejecución integral del harness no se considera PASS.
- **Edge Runtime — recuperación temporal comprobada, login no validado.** La inspección de logs mostró que el contenedor Grace había recibido `shutdown signal received: 15`, sin señal OOM ni error de ejecución de `username-login`. Se inició únicamente el contenedor Edge del proyecto Grace; quedó en estado `running` y el endpoint local de la función respondió HTTP 204 a OPTIONS. Eso confirma arranque y ruta, pero no una respuesta funcional de login. Después, Docker volvió a arrojar HTTP 500 al inspeccionar el gateway Grace y Auth/REST dejaron de responder dentro del timeout local de 4 s. No se reinició Docker, no se tocaron otros stacks y no se usaron credenciales reales.
- **M17-014 — BLOCKED.** La restauración previa falló por privilegios de propietario `supabase_admin`; al evitar propietarios, la función de Realtime falló al establecer `log_min_messages` sin privilegios suficientes. No se modificó el origen. No se repitió la restauración ni se alteraron funciones de Realtime.
- **M07-001 y M09-011 — BLOCKED.** No se registraron operaciones nuevas: al momento de ejecutar no había una sesión sintética funcional ni endpoints locales estables. La evidencia previa sigue siendo parcial (venta persistida sin verificación de recibo/delta exacto de stock; gasto idempotente sin timeout desde UI). No se infiere PASS de persistencia/recorrido UI.
- **Estado actual de entorno:** las comprobaciones loopback recientes de `/auth/v1/health` y `/rest/v1/` agotaron el timeout. El motor presentó HTTP 500 intermitente; no se ejecutaron reset, teardown, limpieza, ni nuevas operaciones financieras. El estado de limpieza no se puede confirmar durante esta indisponibilidad; se conserva sin cambios.
- **Totales vigentes:** **23 PASS, 0 FAIL, 20 BLOCKED**. La línea histórica anterior de M17-009 como FAIL queda supersedida por el test de guard; el harness de integración sigue abortando de forma segura hasta recuperar Docker/Supabase local.
- **Archivos de harness añadidos/modificados en esta continuación:** `scripts/grace-qa-target-guard.ps1` (nuevo), `tests/grace-qa-target-guard.test.ps1` (nuevo), `scripts/test-business-local.ps1` y `scripts/test-browser-local.ps1` (actualizados). No hubo cambios en producción, Supabase Cloud, ni otros proyectos; sin commit, push o despliegue.
## Continuación — clasificación de bloqueos y validación sin Docker (2026-11-28)

### Clasificación de los 20 casos todavía bloqueados

| Grupo | Casos | Entorno mínimo y límite de evidencia |
|---|---|---|
| A — Vite/Playwright, unitarias o estática | M10-017, M11-018, M14-014, M15-007, M15-008, M17-013 | El render/errores/responsive puede probarse con fixtures e interceptores. M10-017 requiere además confirmar los datos numéricos del gráfico; M17-013 compara lógica/etiquetas entre tres módulos. |
| B — PostgreSQL aislado | M06-016, M07-019, M07-020 | Hace falta PostgreSQL con el esquema y migraciones de Grace para validar límites del servidor, persistencia/cálculo tributario exacto y fecha de venta. No requiere GoTrue para la capa SQL, aunque el flujo UI sí requeriría el grupo C. |
| C — Auth/PostgREST/Edge y sesión de aplicación | M02-012, M02-013, M03-014, M04-010, M07-001, M09-011, M13-009, M13-015, M14-011, M14-012 | Se necesita una app conectada a servicios aislados, usuarios sintéticos y sesiones reales; M13-009 necesita Edge (`username-login`). Para M14-011 se requiere guardar y luego renderizar el valor inocuo. |
| D — Restauración/infraestructura especial | M17-014 | Se requiere un destino PostgreSQL aislado con privilegios de superusuario y extensiones/roles compatibles con el origen; una restauración parcial que excluya Realtime no demuestra restauración íntegra. |

### Ejecuciones de esta continuación

- `node --test` focalizado: **70/70 PASS, 0 FAIL, 0 SKIP** en 11 archivos de lógica, contratos, períodos, recibos, workflows, inventario, autenticación y gestión de empleados. Esta evidencia no sustituye los casos que exigen persistencia, UI concreta o autorización real; por ello no cambia por sí sola el estado de ningún caso de la tabla.
- Intento de `reports-visual.spec.mjs`: los cuatro casos no alcanzaron sus aserciones porque `/tests/fixtures/reports-preview.html` cayó en la ruta 404 de TanStack. Un alias HTML temporal servido desde `public` tampoco permitió la prueba: Vite React reportó que no detectaba el preamble al cargar `PageHeader.tsx`. Se retiraron exclusivamente los dos archivos temporales creados para ese intento. No se clasifica como defecto del producto ni como PASS; M10-017 sigue BLOCKED.
- `M14-014`: los tests unitarios anteriores y los 70 tests focalizados respaldan el mapeo seguro de errores, pero no verifican el mensaje visible en una pantalla ante HTTP 403/500. Sigue BLOCKED.
- Se inspeccionó disponibilidad de PostgreSQL nativo en `PATH`; `psql` y `pg_restore` no están instalados/disponibles desde esta sesión. No se instaló software ni se inició otro servidor.
- No se encontró una ruta de pruebas independiente que no dependa de Docker para Auth/PostgREST/Edge. No se hicieron nuevas llamadas a Docker, no se creó un proyecto Supabase externo y no se modificó ningún servicio.

### Recomendación de entorno único mínimo

La opción más completa para los grupos B–D es un **runner Linux temporal dedicado, independiente del Docker Desktop actual**, con una sola instancia de PostgreSQL compatible y el stack local Supabase mínimo (GoTrue, PostgREST, Kong y Edge Runtime). El PostgreSQL del runner debe permitir superusuario para restaurar el dump de QA; se usarán un proyecto y volúmenes exclusivos, puertos loopback y fixtures sintéticos. Esto evita Cloud y otros stacks, cubre Auth/Edge/API además de SQL, y permite clonar/restaurar sin modificar el origen. Requiere acceso a un host/VM Linux y recursos para los servicios; el coste depende de si se reutiliza un host disponible o se alquila uno. La alternativa de instalar solo PostgreSQL nativo es más pequeña y de bajo coste, pero no desbloquea C ni recupera `username-login`; una nueva instancia Supabase Cloud tendría menor carga operativa pero requiere autorización separada, puede tener coste y no ofrece privilegios de superusuario para una restauración fiel. No se inició ninguna de estas alternativas.

### Estado resultante

- **Nuevos casos cerrados:** 0. Los 70 tests unitarios pasan, pero ninguno completa todos los criterios de aceptación de los casos bloqueados.
- **Totales:** **23 PASS, 0 FAIL, 20 BLOCKED**.
- **Errores funcionales nuevos:** ninguno demostrado. Se mantienen fallos del harness de preview y la inestabilidad previa de Docker como bloqueos de infraestructura.
- **Intervención necesaria:** disponer/autorizarnos un runner Linux aislado (o recuperar Docker Desktop en otra sesión autorizada) para C; tener PostgreSQL con privilegios adecuados para B y D. La inspección UI puede continuar en cuanto el fixture Vite/Playwright se sirva con un entrypoint compatible; no se debe etiquetar como validación autenticada.
- Sin cambios en Supabase Cloud/producción, sin instalaciones, migraciones, commits, push o despliegues. Se preservaron M03-002, M04-012, M10-011 y los demás cambios existentes.
