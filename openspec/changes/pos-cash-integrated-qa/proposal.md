# Proposal

## Why

The approved daily cash feature has a reproducible authorization failure when an active administrator enables its existing settings flag. The local stack is healthy and isolated, and source review shows the authenticated role lacks column-level UPDATE on the new flag; the existing administrator-only RLS policy should remain the authorization boundary.

## What Changes

- Add the narrowly scoped `UPDATE (cash_control_enabled)` column grant for `authenticated`; keep the existing administrator-only RLS policy and all other column grants unchanged.
- Add SQL regression coverage proving an active administrator can update the flag and an employee cannot; keep the default off and test inside a rollback transaction.
- Repair the browser print fixture path that currently returns 404, then run the existing label and receipt regressions.
- Run real local Auth/PostgREST-backed tests for the POS, combined payment allocations, cash opening, movements, and close with and without differences; retain synthetic data and verify teardown.

## Capabilities

### New Capabilities

None. This Change corrects implementation of the already-approved `daily-shared-cash-close` and `integrated-pos-ui` contracts and adds regression evidence; it does not introduce a new product capability.

### Modified Capabilities

None. The authorization and cash behavior are already specified in the approved Change. `skip_specs: true` is used because this is a narrow implementation correction and QA Change with no new behavioral requirement.

## Impact

- One additive SQL migration and focused SQL/browser tests.
- Playwright fixture routing only if the 404 is confirmed to be a harness path defect.
- Local QA project `graceposallocbec162c` only. No Cloud migration, deployment, push, or production data changes.
