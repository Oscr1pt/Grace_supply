BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_cash_employee uuid := 'dca50000-0000-4000-8000-000000000001';
  v_no_permission uuid := 'dca50000-0000-4000-8000-000000000002';
  v_inactive uuid := 'dca50000-0000-4000-8000-000000000003';
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles
   WHERE role = 'admin' AND active LIMIT 1;
  PERFORM set_config('qa.cash.admin', v_admin::text, true);
  PERFORM set_config('qa.cash.employee', v_cash_employee::text, true);
  PERFORM set_config('qa.cash.no_permission', v_no_permission::text, true);
  PERFORM set_config('qa.cash.inactive', v_inactive::text, true);

  INSERT INTO auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES
    (v_cash_employee, 'authenticated', 'authenticated', 'cash-authorized@example.test', '', clock_timestamp(), '{"provider":"email","providers":["email"]}', '{}', clock_timestamp(), clock_timestamp()),
    (v_no_permission, 'authenticated', 'authenticated', 'cash-denied@example.test', '', clock_timestamp(), '{"provider":"email","providers":["email"]}', '{}', clock_timestamp(), clock_timestamp()),
    (v_inactive, 'authenticated', 'authenticated', 'cash-inactive@example.test', '', clock_timestamp(), '{"provider":"email","providers":["email"]}', '{}', clock_timestamp(), clock_timestamp());

  INSERT INTO public.user_profiles(auth_user_id, username, name, role, permissions, active)
  VALUES
    (v_cash_employee, 'qa_cash_ok', 'QA Caja Autorizado', 'employee', ARRAY['cash'], true),
    (v_no_permission, 'qa_cash_no', 'QA Caja Sin Permiso', 'employee', ARRAY['sales'], true),
    (v_inactive, 'qa_cash_off', 'QA Caja Inactivo', 'admin', ARRAY['cash'], false);

  UPDATE public.settings SET cash_control_enabled = true
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
END
$setup$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

DO $checks$
DECLARE
  v_open jsonb;
  v_retry jsonb;
  v_status jsonb;
  v_error text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.admin'), true);
  v_open := public.open_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000101', 'opening_amount', '1250.00'));
  v_retry := public.open_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000101', 'opening_amount', '1250.00'));
  IF v_open->>'session_id' IS DISTINCT FROM v_retry->>'session_id'
    OR v_open->>'status' <> 'open' OR (v_open->>'opening_amount')::numeric <> 1250 THEN
    RAISE EXCEPTION 'cash_open_retry_not_idempotent';
  END IF;
  v_status := public.get_cash_control_status();
  IF (v_status->>'enabled')::boolean IS DISTINCT FROM true
    OR v_status->'session'->>'id' IS DISTINCT FROM v_open->>'session_id' THEN
    RAISE EXCEPTION 'cash_status_did_not_return_open_session';
  END IF;

  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.employee'), true);
  v_status := public.get_cash_control_status();
  IF v_status->'session'->>'id' IS DISTINCT FROM v_open->>'session_id'
    OR (public.list_cash_sessions(p_page := 1, p_page_size := 5)->>'total_count')::integer < 1 THEN
    RAISE EXCEPTION 'cash_permission_cannot_read_session';
  END IF;

  FOREACH v_error IN ARRAY ARRAY[current_setting('qa.cash.no_permission'), current_setting('qa.cash.inactive')] LOOP
    PERFORM set_config('request.jwt.claim.sub', v_error, true);
    BEGIN
      PERFORM public.get_cash_control_status();
      RAISE EXCEPTION 'cash_status_unexpectedly_authorized';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
  END LOOP;

  PERFORM set_config('request.jwt.claim.sub', '', true);
  BEGIN
    PERFORM public.get_cash_control_status();
    RAISE EXCEPTION 'cash_status_allowed_anonymous';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  IF has_function_privilege('anon', 'public.get_cash_control_status()', 'EXECUTE')
    OR has_function_privilege('anon', 'public.open_cash_session(jsonb)', 'EXECUTE')
    OR NOT has_function_privilege('authenticated', 'public.open_cash_session(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'cash_rpc_execute_grants_invalid';
  END IF;
END
$checks$;

RESET ROLE;
ROLLBACK;
