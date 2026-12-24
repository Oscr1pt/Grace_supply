-- Grant only the flag column. The existing settings_update RLS policy still
-- restricts writes to active administrators.
BEGIN;
GRANT UPDATE (cash_control_enabled) ON public.settings TO authenticated;
COMMIT;
