BEGIN;

DO $test$
DECLARE v_default text; v_nullable text; v_constraint text;
BEGIN
  SELECT column_default, is_nullable INTO v_default, v_nullable
    FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'settings' AND column_name = 'cash_control_enabled';
  IF v_default NOT IN ('false', 'false::boolean') OR v_nullable <> 'NO' THEN
    RAISE EXCEPTION 'cash_control_flag_not_safe_by_default';
  END IF;

  SELECT pg_get_constraintdef(oid) INTO v_constraint
    FROM pg_constraint WHERE conrelid = 'public.user_profiles'::regclass
      AND conname = 'user_profiles_permissions_check';
  IF v_constraint IS NULL OR position('cash' IN v_constraint) = 0 THEN
    RAISE EXCEPTION 'cash_permission_not_allowed_by_profile_contract';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_index WHERE indexrelid = 'public.cash_sessions_business_date_key'::regclass
      AND indisunique) OR NOT EXISTS (
    SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND indexname = 'cash_sessions_single_open_idx'
      AND indexdef ILIKE '%WHERE (status = ''open''::text)%'
  ) THEN
    RAISE EXCEPTION 'cash_session_daily_uniqueness_missing';
  END IF;

  IF NOT (
    SELECT bool_and(c.relrowsecurity)
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relname = ANY(ARRAY[
       'cash_sessions', 'cash_movements', 'cash_session_closures', 'cash_session_method_counts'
     ])
  ) THEN
    RAISE EXCEPTION 'cash_rls_not_enabled';
  END IF;

  IF has_table_privilege('authenticated', 'public.cash_sessions', 'INSERT')
    OR has_table_privilege('authenticated', 'public.cash_movements', 'INSERT')
    OR has_table_privilege('authenticated', 'public.cash_session_closures', 'INSERT')
    OR has_table_privilege('authenticated', 'public.cash_session_method_counts', 'INSERT') THEN
    RAISE EXCEPTION 'cash_direct_insert_privilege_granted';
  END IF;

  IF EXISTS (SELECT 1 FROM public.sales WHERE cash_session_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.credit_payments WHERE cash_session_id IS NOT NULL)
    OR EXISTS (SELECT 1 FROM public.payment_reversals WHERE cash_session_id IS NOT NULL) THEN
    RAISE EXCEPTION 'historical_rows_were_backfilled_with_cash_session';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_attribute a WHERE a.attrelid = 'public.cash_session_method_counts'::regclass
      AND a.attname = 'difference' AND a.attgenerated = 's'
  ) THEN
    RAISE EXCEPTION 'method_difference_not_server_generated';
  END IF;
END
$test$;

ROLLBACK;
