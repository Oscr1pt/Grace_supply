# Design

## Context

See `proposal.md`. The local QA stack is identified by Docker labels as `graceposallocbec162c`, owned by its dedicated Grace QA workdir. Auth and REST health endpoints respond, PostgreSQL is healthy, the cash flag is false, and there is no open cash session. The repository's existing `settings_update` RLS policy requires `private.is_active_admin()`, but the later column-level grant list omits `cash_control_enabled`.

## Goals / Non-Goals

**Goals:** Correct the missing column privilege without widening RLS; execute current UI and financial integration contracts against local Auth, PostgREST, and PostgreSQL; make teardown observable and safe.

**Non-Goals:** Change authorization predicates, give employees settings permission, use service role in the browser, alter financial posting behavior, touch Cloud, or create permanent demo operations.

## Decisions

- Add a migration containing only `GRANT UPDATE (cash_control_enabled) ON public.settings TO authenticated`. PostgreSQL RLS remains the active-admin condition; `authenticated` is the database role to which the application session maps. Granting whole-table UPDATE or adding a bypass RPC was rejected.
- Add a transactional SQL test for effective column privilege and row-level admin/employee behavior. The test rolls back synthetic rows and updates.
- Use the already-running dedicated local POS QA stack and existing explicit harness identity guard. Do not use the repository `project_id` value to target that stack; obtain the local API metadata only from the stack's own workdir and require loopback.
- Fix the print fixture route only if the failure is shown to come from a fixture file being outside Vite's public root; retain the real label/receipt print assertions.
- Run the cash integration suite with unique synthetic Auth users and exact fixture cleanup, then check the flag returns to its prior value and no open sessions or test rows remain.

## Risks / Trade-offs

- A grant without RLS would widen access; the migration leaves RLS untouched and tests the employee denial.
- A test could leave a flag or cash session behind; the test checks initial state, uses unique fixture IDs, and verifies cleanup before reporting PASS.
- A 404 may mask a missing test fixture rather than a product defect; keep this correction limited to test-server routing.
- Existing `username-login` Edge Runtime health is not yet established; direct GoTrue sign-in can validate real Auth/PostgREST while the application's normal username flow is separately reported if the function cannot respond.

## Migration Plan

1. Verify and dry-run against only the local dedicated QA workdir.
2. Apply the new migration only to the local isolated stack.
3. Verify migration/version, column privilege, existing RLS policy, and flag state.
4. Run SQL and browser integration tests, then verify teardown.
5. Do not push, deploy, or apply any remote migration.

Local rollback, only if the isolated test is discarded, is `REVOKE UPDATE (cash_control_enabled) ON public.settings FROM authenticated`; do not apply rollback automatically because it recreates the reproduced authorization defect.
