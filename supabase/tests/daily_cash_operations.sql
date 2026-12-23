BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_cash_employee uuid := 'dca50000-0000-4000-8000-000000000011';
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles
   WHERE role = 'admin' AND active LIMIT 1;
  PERFORM set_config('qa.cash.admin', v_admin::text, true);
  PERFORM set_config('qa.cash.employee', v_cash_employee::text, true);

  INSERT INTO auth.users(id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  VALUES (v_cash_employee, 'authenticated', 'authenticated', 'cash-operations@example.test', '',
    clock_timestamp(), '{"provider":"email","providers":["email"]}', '{}', clock_timestamp(), clock_timestamp());
  INSERT INTO public.user_profiles(auth_user_id, username, name, role, permissions, active)
  VALUES (v_cash_employee, 'qa_cash_ops', 'QA Caja Operaciones', 'employee', ARRAY['cash'], true);
  UPDATE public.settings SET cash_control_enabled = true
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
END
$setup$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

DO $checks$
DECLARE
  v_session jsonb;
  v_open uuid;
  v_move jsonb;
  v_retry jsonb;
  v_close jsonb;
  v_detail jsonb;
  v_preview jsonb;
  v_responsibles jsonb;
  v_page jsonb;
  v_counts jsonb := jsonb_build_array(
    jsonb_build_object('method', 'efectivo', 'verified_amount', '1320.00'),
    jsonb_build_object('method', 'tarjeta', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'transferencia', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'otro', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'cheque', 'verified_amount', '0.00')
  );
  v_request jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.admin'), true);
  v_session := public.open_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000111', 'opening_amount', '1250.00'));
  v_open := (v_session->>'session_id')::uuid;

  PERFORM set_config('request.jwt.claim.sub', current_setting('qa.cash.employee'), true);
  v_request := jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000112',
    'direction', 'entrada', 'method', 'efectivo', 'amount', '100.00', 'concept', 'Fondo sintético');
  v_move := public.post_cash_movement(v_request);
  v_retry := public.post_cash_movement(v_request);
  IF v_move->>'movement_id' IS DISTINCT FROM v_retry->>'movement_id'
    OR (SELECT count(*) FROM public.cash_movements WHERE session_id = v_open) <> 1 THEN
    RAISE EXCEPTION 'cash_movement_retry_not_idempotent';
  END IF;
  PERFORM public.post_cash_movement(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000113',
    'direction', 'salida', 'method', 'efectivo', 'amount', '30.00', 'concept', 'Compra sintética'));
  PERFORM public.post_cash_movement(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000114',
    'direction', 'salida', 'method', 'transferencia', 'amount', '20.00', 'concept', 'Pago sintético'));
  v_preview := public.get_cash_session_close_preview(v_open);
  v_responsibles := public.list_cash_session_responsibles();
  IF (SELECT (entry->>'expected_amount')::numeric FROM jsonb_array_elements(v_preview->'counts') entry
      WHERE entry->>'method' = 'efectivo') <> 1320.00
    OR (SELECT (entry->>'expected_amount')::numeric FROM jsonb_array_elements(v_preview->'counts') entry
      WHERE entry->>'method' = 'transferencia') <> -20.00
    OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_responsibles) r
      WHERE r->>'id' = current_setting('qa.cash.admin')) THEN
    RAISE EXCEPTION 'cash_close_preview_or_responsibles_incorrect';
  END IF;

  BEGIN
    PERFORM public.close_cash_session(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000115',
      'session_id', v_open, 'counts', v_counts));
    RAISE EXCEPTION 'cash_close_without_reason_was_allowed';
  EXCEPTION WHEN invalid_parameter_value THEN
    IF SQLERRM <> 'cash_close_reason_required' THEN RAISE; END IF;
  END;
  IF (SELECT status FROM public.cash_sessions WHERE id = v_open) <> 'open'
    OR EXISTS (SELECT 1 FROM public.cash_session_method_counts WHERE session_id = v_open) THEN
    RAISE EXCEPTION 'failed_close_left_partial_evidence';
  END IF;

  v_counts := jsonb_set(v_counts, '{2,verified_amount}', '"0.00"'::jsonb);
  v_close := public.close_cash_session(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000116',
    'session_id', v_open, 'counts', v_counts, 'reason', 'Diferencia sintética documentada'));
  IF v_close->>'status' <> 'closed'
    OR (SELECT expected_amount FROM public.cash_session_method_counts WHERE session_id = v_open AND method = 'efectivo') <> 1320.00
    OR (SELECT expected_amount FROM public.cash_session_method_counts WHERE session_id = v_open AND method = 'transferencia') <> -20.00
    OR (SELECT difference FROM public.cash_session_method_counts WHERE session_id = v_open AND method = 'transferencia') <> 20.00 THEN
    RAISE EXCEPTION 'cash_close_amounts_incorrect';
  END IF;
  v_retry := public.close_cash_session(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000116',
    'session_id', v_open, 'counts', v_counts, 'reason', 'Diferencia sintética documentada'));
  IF v_retry->>'session_id' IS DISTINCT FROM v_close->>'session_id'
    OR (SELECT count(*) FROM public.cash_session_closures WHERE session_id = v_open) <> 1 THEN
    RAISE EXCEPTION 'cash_close_retry_not_idempotent';
  END IF;
  v_detail := public.get_cash_session_detail(v_open);
  IF v_detail->'closure'->>'reason' <> 'Diferencia sintética documentada'
    OR jsonb_array_length(v_detail->'movements') <> 3
    OR NOT (v_detail->'closure'->'annulments_by_method' = '{}'::jsonb) THEN
    RAISE EXCEPTION 'cash_session_detail_incomplete';
  END IF;

  v_page := public.list_cash_sessions(p_status => 'closed', p_result => 'con_diferencias', p_page => 1, p_page_size => 1);
  IF (v_page->>'total_count')::integer <> 1 OR jsonb_array_length(v_page->'items') <> 1
    OR v_page->'items'->0->>'id' IS DISTINCT FROM v_open::text THEN
    RAISE EXCEPTION 'cash_history_filters_or_first_page_incorrect';
  END IF;
  v_page := public.list_cash_sessions(p_status => 'closed', p_result => 'con_diferencias', p_page => 2, p_page_size => 1);
  IF (v_page->>'total_count')::integer <> 1 OR jsonb_array_length(v_page->'items') <> 0 THEN
    RAISE EXCEPTION 'cash_history_second_page_incorrect';
  END IF;

  IF has_table_privilege('authenticated', 'public.cash_movements', 'INSERT')
    OR has_table_privilege('authenticated', 'public.cash_session_method_counts', 'INSERT')
    OR NOT has_function_privilege('authenticated', 'public.get_cash_session_detail(uuid)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.get_cash_session_detail(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'cash_direct_write_or_rpc_grants_invalid';
  END IF;
END
$checks$;

RESET ROLE;
ROLLBACK;
