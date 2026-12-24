BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_employee uuid := gen_random_uuid();
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles
    WHERE role = 'admin' AND active LIMIT 1;
  PERFORM set_config('qa.cash.settings.admin', v_admin::text, true);
  PERFORM set_config('qa.cash.settings.employee', v_employee::text, true);

  INSERT INTO auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_employee, 'authenticated', 'authenticated',
    'cash-settings-' || replace(v_employee::text, '-', '') || '@example.test', '',
    clock_timestamp(), '{"provider":"email","providers":["email"]}', '{}',
    clock_timestamp(), clock_timestamp());

  INSERT INTO public.user_profiles(auth_user_id, username, name, role, permissions, active)
  VALUES (v_employee, 'cash_settings_' || replace(v_employee::text, '-', ''),
    'Synthetic settings QA', 'employee', ARRAY['sales'], true);
END
$setup$;

DO $privileges$
BEGIN
  IF NOT has_column_privilege('authenticated', 'public.settings', 'cash_control_enabled', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated_cash_flag_column_update_missing';
  END IF;
  IF has_column_privilege('anon', 'public.settings', 'cash_control_enabled', 'UPDATE') THEN
    RAISE EXCEPTION 'anonymous_cash_flag_column_update_granted';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policy p
    WHERE p.polrelid = 'public.settings'::regclass
      AND p.polname = 'settings_update'
      AND p.polcmd = 'w'
      AND pg_get_expr(p.polqual, p.polrelid) LIKE '%is_active_admin%'
      AND pg_get_expr(p.polwithcheck, p.polrelid) LIKE '%is_active_admin%'
  ) THEN
    RAISE EXCEPTION 'settings_admin_only_update_policy_changed';
  END IF;
END
$privileges$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);
DO $authorization$
DECLARE v_rows integer;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.settings.admin'), true);
  UPDATE public.settings SET cash_control_enabled = cash_control_enabled
    WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 1 THEN RAISE EXCEPTION 'active_admin_cannot_update_cash_flag'; END IF;

  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.settings.employee'), true);
  UPDATE public.settings SET cash_control_enabled = NOT cash_control_enabled
    WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  IF v_rows <> 0 THEN RAISE EXCEPTION 'employee_updated_cash_flag'; END IF;
END
$authorization$;

RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.role', 'anon', true);
DO $anonymous$
BEGIN
  BEGIN
    UPDATE public.settings SET cash_control_enabled = NOT cash_control_enabled
      WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
    RAISE EXCEPTION 'anonymous_updated_cash_flag';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$anonymous$;

RESET ROLE;
ROLLBACK;
