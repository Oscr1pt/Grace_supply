# Proposal

## Why

Grace Supply needs a reliable daily close for its single physical cash box. Without an authorized opening, method-level reconciliation, and auditable close, staff cannot verify the day's cash activity or prevent sales after closing.

## What Changes

- Add an administrator-controlled cash-control flag, disabled by default, and an opt-in `cash` permission for employees authorized to manage the shared box.
- Add one shared cash session per `America/Santo_Domingo` business day, with opening float, manual method-aware movements, one close, and filtered paginated history.
- Reconcile sale allocations, client and supplier credit payments, payment reversals, and manual movements by recorded method. Show credit sales separately. Do not infer a cash refund from an annulment.
- Require an open session for new sales and credit-payment postings only while cash control is enabled; serialize posting and closing against the same session.
- Add opening and close actions to the existing Sales screen, with movement and history views. Do not add a sidebar module.
- Keep the feature disabled until an administrator opts in; do not backfill historical sales or payment methods.

## Capabilities

### New Capabilities
- `daily-cash-control`: daily shared-box opening, authorized movements, method-level reconciliation, close, and history.

### Modified Capabilities
- `atomic-business-posting`: when cash control is enabled, new sales and credit-payment operations must be attached to an open daily cash session and serialized with close.

## Impact

- Additive PostgreSQL migration(s) for settings, employee permission, cash-session evidence, and protected RPCs; no historical financial rows are rewritten.
- Update database types, settings and employee permission UI, the existing Sales screen, and focused SQL/unit/browser tests.
- No new package, sidebar module, remote migration, production data change, or integrated POS redesign.
