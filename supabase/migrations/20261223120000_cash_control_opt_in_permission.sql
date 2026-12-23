-- Daily shared cash close: safe opt-in and explicit employee authorization.
-- Existing profiles keep their current permissions; no financial rows are changed.
BEGIN;

ALTER TABLE public.settings
  ADD COLUMN cash_control_enabled boolean NOT NULL DEFAULT false;

ALTER TABLE public.user_profiles
  DROP CONSTRAINT user_profiles_permissions_check,
  ADD CONSTRAINT user_profiles_permissions_check
    CHECK (permissions <@ ARRAY[
      'dashboard', 'clients', 'suppliers', 'inventory', 'sales', 'purchases',
      'expenses', 'settings', 'cash'
    ]::text[]);

COMMIT;
