BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_employee constant uuid := 'a8200000-0000-4000-8000-000000000001';
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles
    WHERE role = 'admin' AND active ORDER BY auth_user_id LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.cash_sessions WHERE status = 'open') THEN
    RAISE EXCEPTION 'Run this fixture only on an isolated database without an open shift';
  END IF;
  INSERT INTO auth.users(id, email, email_confirmed_at)
  VALUES (v_employee, 'refine-settings-employee@example.test', now());
  INSERT INTO public.user_profiles(auth_user_id, username, name, role, permissions, active)
  VALUES (v_employee, 'refine-settings-employee', 'Synthetic employee', 'employee', ARRAY['sales'], true);
  PERFORM set_config('qa.settings.admin', v_admin::text, true);
  IF has_column_privilege('anon', 'public.settings', 'default_sales_customer_mode', 'UPDATE')
    OR has_table_privilege('anon', 'public.sales_receipt_settings', 'SELECT') THEN
    RAISE EXCEPTION 'Unexpected anonymous access';
  END IF;
END
$setup$;

SET LOCAL ROLE authenticated;
DO $checks$
DECLARE
  v_count integer;
  v_session uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.settings.admin'), true);
  IF (SELECT default_sales_customer_mode FROM public.settings) <> 'occasional' THEN
    RAISE EXCEPTION 'Expected occasional customer by default';
  END IF;
  UPDATE public.settings SET default_sales_customer_mode = 'registered', cash_control_enabled = true;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 1 THEN RAISE EXCEPTION 'Administrator could not update settings'; END IF;

  BEGIN
    UPDATE public.settings SET default_sales_customer_mode = 'unknown';
    RAISE EXCEPTION 'Database accepted invalid customer mode';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  PERFORM set_config('request.jwt.claim.sub', 'a8200000-0000-4000-8000-000000000001', true);
  IF (SELECT default_sales_customer_mode FROM public.sales_receipt_settings) IS DISTINCT FROM 'registered' THEN
    RAISE EXCEPTION 'Sales projection did not expose the business default';
  END IF;
  UPDATE public.settings SET default_sales_customer_mode = 'occasional';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count <> 0 THEN RAISE EXCEPTION 'Employee could change the business default'; END IF;

  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.settings.admin'), true);
  v_session := (public.open_cash_session(jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'opening_amount', '0.00'))->>'session_id')::uuid;
  IF v_session IS NULL THEN RAISE EXCEPTION 'Could not open synthetic shift'; END IF;
  BEGIN
    UPDATE public.settings SET cash_control_enabled = false;
    RAISE EXCEPTION 'Disabling cash control with an open shift succeeded';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'cash_session_must_close_before_disabling_control' THEN RAISE; END IF;
  END;
  IF (SELECT cash_control_enabled FROM public.settings) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Rejected write altered the flag';
  END IF;
END
$checks$;

ROLLBACK;
