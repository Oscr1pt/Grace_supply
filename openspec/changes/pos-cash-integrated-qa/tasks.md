# Tasks

## 1. Authorization repair

- [x] 1.1 Add the additive column-only grant migration; verify existing admin-only RLS remains unchanged and the flag still defaults off.
- [x] 1.2 Add transactional SQL coverage: admin update permitted, employee/anonymous update rejected, and no persistent fixture changes.

## 2. Print regression harness

- [x] 2.1 Identify the source of the fixture 404 and fix only the test harness path/server configuration if confirmed.
- [x] 2.2 Run label and receipt print regression tests and inspect generated output/page counts where supported.

## 3. Real local integrated QA

- [x] 3.1 Verify local Auth/PostgREST/PostgreSQL/Edge endpoints and user/permission fixtures without contacting Cloud.
- [x] 3.2 Run real Auth/PostgREST settings toggle test with active admin and employee denial.
- [x] 3.3 Run POS real-backend tests for cash, credit, combined allocations, and server-rejected incomplete/closed-session operations.
- [x] 3.4 Run cash open, manual movement, close with zero difference, close with difference and required reason, and duplicate/concurrency checks where supported.
- [x] 3.5 Verify teardown: prior flag restored, no open test sessions, and no synthetic sales/credits/expenses left behind.

## 4. Final verification

- [x] 4.1 Run focused unit/SQL/Playwright suites, TypeScript, ESLint, Prettier check, build, OpenSpec strict, and `git diff --check`.
- [x] 4.2 Record exact local evidence, manual QA steps, remaining physical/manual checks, and confirm no Cloud operations.
- [x] 4.3 Registrar la aprobación manual del POS y cuadres, confirmar la regresión de Gastos y revisar los PDF de Reportes en semana, mes y año antes de preparar la publicación.
