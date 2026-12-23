-- Daily shared cash close: manual method-aware movements and immutable close.
BEGIN;

CREATE OR REPLACE FUNCTION private.cash_expected_by_method(p_session_id uuid)
RETURNS TABLE(method text, expected_amount numeric(14,2))
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
  WITH methods(method) AS (
    VALUES ('efectivo'::text), ('tarjeta'::text), ('transferencia'::text), ('otro'::text), ('cheque'::text)
  ), flows AS (
    SELECT a.method, a.amount::numeric AS amount
      FROM public.sales s JOIN public.sale_payment_allocations a ON a.sale_id = s.id
     WHERE s.cash_session_id = p_session_id AND a.method <> 'credito'
    UNION ALL
    SELECT cp.method, CASE WHEN cp.client_credit_id IS NOT NULL THEN cp.amount ELSE -cp.amount END
      FROM public.credit_payments cp WHERE cp.cash_session_id = p_session_id
    UNION ALL
    SELECT cp.method, CASE WHEN cp.client_credit_id IS NOT NULL THEN -pr.amount ELSE pr.amount END
      FROM public.payment_reversals pr JOIN public.credit_payments cp ON cp.id = pr.payment_id
     WHERE pr.cash_session_id = p_session_id
    UNION ALL
    SELECT cm.method, CASE WHEN cm.direction = 'entrada' THEN cm.amount ELSE -cm.amount END
      FROM public.cash_movements cm WHERE cm.session_id = p_session_id
  )
  SELECT m.method,
    ((CASE WHEN m.method = 'efectivo' THEN s.opening_amount ELSE 0 END)
      + coalesce(sum(f.amount), 0))::numeric(14,2)
    FROM methods m CROSS JOIN public.cash_sessions s
    LEFT JOIN flows f ON f.method = m.method
   WHERE s.id = p_session_id
   GROUP BY m.method, s.opening_amount
$function$;

CREATE OR REPLACE FUNCTION public.post_cash_movement(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_actor uuid := private.require_business_permission('cash');
  v_enabled boolean;
  v_direction text;
  v_method text;
  v_amount_text text;
  v_amount numeric(14,2);
  v_concept text;
  v_session uuid;
  v_operation uuid;
  v_previous jsonb;
  v_movement uuid := gen_random_uuid();
  v_result jsonb;
BEGIN
  IF p_request IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_cash_movement' USING ERRCODE = '22023';
  END IF;
  SELECT cash_control_enabled INTO STRICT v_enabled FROM public.settings
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  IF NOT v_enabled THEN RAISE EXCEPTION 'cash_control_disabled' USING ERRCODE = '55000'; END IF;
  v_direction := p_request->>'direction';
  v_method := p_request->>'method';
  v_amount_text := p_request->>'amount';
  v_concept := btrim(coalesce(p_request->>'concept', ''));
  IF v_direction NOT IN ('entrada', 'salida')
    OR v_method NOT IN ('efectivo', 'tarjeta', 'transferencia', 'otro', 'cheque')
    OR v_amount_text IS NULL OR v_amount_text !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$'
    OR length(v_concept) NOT BETWEEN 1 AND 240 THEN
    RAISE EXCEPTION 'invalid_cash_movement' USING ERRCODE = '22023';
  END IF;
  v_amount := v_amount_text::numeric(14,2);
  IF v_amount <= 0 THEN RAISE EXCEPTION 'invalid_cash_movement_amount' USING ERRCODE = '22023'; END IF;
  SELECT operation_id, prior_result INTO v_operation, v_previous
    FROM private.reserve_business_operation(v_actor, 'cash_movement', p_request);
  IF v_previous IS NOT NULL THEN RETURN v_previous; END IF;

  SELECT id INTO v_session FROM public.cash_sessions
   WHERE status = 'open'
     AND business_date = timezone('America/Santo_Domingo', clock_timestamp())::date
   FOR UPDATE;
  IF v_session IS NULL THEN RAISE EXCEPTION 'cash_session_not_open' USING ERRCODE = '55000'; END IF;
  INSERT INTO public.cash_movements(id, session_id, direction, method, amount, concept, actor_id, operation_id)
  VALUES (v_movement, v_session, v_direction, v_method, v_amount, v_concept, v_actor, v_operation);
  v_result := jsonb_build_object(
    'operation_id', v_operation, 'document_id', v_session, 'session_id', v_session,
    'movement_id', v_movement, 'direction', v_direction, 'method', v_method,
    'amount', v_amount::text, 'total', v_amount::text, 'concept', v_concept
  );
  PERFORM private.finish_business_operation(v_operation, v_result);
  RETURN v_result;
END
$function$;

CREATE OR REPLACE FUNCTION public.close_cash_session(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_actor uuid := private.require_business_permission('cash');
  v_enabled boolean;
  v_session public.cash_sessions%ROWTYPE;
  v_operation uuid;
  v_previous jsonb;
  v_counts jsonb;
  v_entry jsonb;
  v_method text;
  v_verified_text text;
  v_verified numeric(14,2);
  v_reason text := nullif(btrim(coalesce(p_request->>'reason', '')), '');
  v_input_methods text[] := ARRAY[]::text[];
  v_expected numeric(14,2);
  v_credit_total numeric(14,2);
  v_annulments jsonb;
  v_difference_exists boolean := false;
  v_closed_at timestamptz;
  v_result jsonb;
  v_count_rows jsonb := '[]'::jsonb;
BEGIN
  IF p_request IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object'
    OR jsonb_typeof(p_request->'counts') IS DISTINCT FROM 'array'
    OR jsonb_array_length(p_request->'counts') <> 5 THEN
    RAISE EXCEPTION 'invalid_cash_close_request' USING ERRCODE = '22023';
  END IF;
  SELECT cash_control_enabled INTO STRICT v_enabled FROM public.settings
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  IF NOT v_enabled THEN RAISE EXCEPTION 'cash_control_disabled' USING ERRCODE = '55000'; END IF;

  SELECT operation_id, prior_result INTO v_operation, v_previous
    FROM private.reserve_business_operation(v_actor, 'cash_close', p_request);
  IF v_previous IS NOT NULL THEN RETURN v_previous; END IF;

  SELECT * INTO v_session FROM public.cash_sessions
   WHERE id = nullif(p_request->>'session_id', '')::uuid
   FOR UPDATE;
  IF NOT FOUND OR v_session.status <> 'open' THEN
    RAISE EXCEPTION 'cash_session_not_open' USING ERRCODE = '55000';
  END IF;
  v_closed_at := clock_timestamp();

  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_request->'counts') LOOP
    IF jsonb_typeof(v_entry) IS DISTINCT FROM 'object'
      OR (SELECT count(*) FROM jsonb_object_keys(v_entry)) <> 2 THEN
      RAISE EXCEPTION 'invalid_cash_close_method_counts' USING ERRCODE = '22023';
    END IF;
    v_method := v_entry->>'method';
    v_verified_text := v_entry->>'verified_amount';
    IF v_method NOT IN ('efectivo', 'tarjeta', 'transferencia', 'otro', 'cheque')
      OR v_method = ANY(v_input_methods)
      OR v_verified_text IS NULL OR v_verified_text !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' THEN
      RAISE EXCEPTION 'invalid_cash_close_method_counts' USING ERRCODE = '22023';
    END IF;
    v_verified := v_verified_text::numeric(14,2);
    SELECT expected_amount INTO STRICT v_expected
      FROM private.cash_expected_by_method(v_session.id) WHERE method = v_method;
    IF v_verified <> v_expected THEN v_difference_exists := true; END IF;
    v_count_rows := v_count_rows || jsonb_build_array(jsonb_build_object(
      'method', v_method, 'expected_amount', v_expected::text,
      'verified_amount', v_verified::text, 'difference', (v_verified - v_expected)::numeric(14,2)::text
    ));
    v_input_methods := array_append(v_input_methods, v_method);
  END LOOP;
  IF cardinality(v_input_methods) <> 5 THEN
    RAISE EXCEPTION 'invalid_cash_close_method_counts' USING ERRCODE = '22023';
  END IF;
  IF v_difference_exists AND v_reason IS NULL THEN
    RAISE EXCEPTION 'cash_close_reason_required' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(sum(a.amount), 0)::numeric(14,2) INTO v_credit_total
    FROM public.sales s JOIN public.sale_payment_allocations a ON a.sale_id = s.id
   WHERE s.cash_session_id = v_session.id AND a.method = 'credito';

  SELECT coalesce(jsonb_object_agg(method, amount::text), '{}'::jsonb) INTO v_annulments
  FROM (
    SELECT a.method, sum(a.amount)::numeric(14,2) AS amount
      FROM public.financial_compensations fc
      JOIN public.sales s ON fc.original_type = 'sale' AND s.id = fc.original_id
      JOIN public.sale_payment_allocations a ON a.sale_id = s.id
     WHERE fc.compensation_type = 'annulment'
       AND fc.occurred_at >= (v_session.business_date::timestamp AT TIME ZONE 'America/Santo_Domingo')
       AND fc.occurred_at < ((v_session.business_date + 1)::timestamp AT TIME ZONE 'America/Santo_Domingo')
     GROUP BY a.method
  ) annulled;

  INSERT INTO public.cash_session_closures(session_id, operation_id, closed_by, closed_at,
    credit_sales_total, annulments_by_method, reason)
  VALUES (v_session.id, v_operation, v_actor, v_closed_at, v_credit_total, v_annulments, v_reason);
  INSERT INTO public.cash_session_method_counts(session_id, method, expected_amount, verified_amount)
    SELECT v_session.id, item->>'method',
      (item->>'expected_amount')::numeric(14,2), (item->>'verified_amount')::numeric(14,2)
    FROM jsonb_array_elements(v_count_rows) item;
  UPDATE public.cash_sessions SET status = 'closed', closed_by = v_actor, closed_at = v_closed_at
   WHERE id = v_session.id;
  v_result := jsonb_build_object(
    'operation_id', v_operation, 'document_id', v_session.id, 'session_id', v_session.id,
    'status', 'closed', 'closed_by', v_actor, 'closed_at', v_closed_at,
    'counts', v_count_rows, 'credit_sales_total', v_credit_total::text,
    'annulments_by_method', v_annulments, 'reason', v_reason,
    'total', v_credit_total::text
  );
  PERFORM private.finish_business_operation(v_operation, v_result);
  RETURN v_result;
END
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_session_detail(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE v_result jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (private.has_permission('cash') OR private.is_active_admin()) THEN
    RAISE EXCEPTION 'cash_control_not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT jsonb_build_object(
    'session', jsonb_build_object(
      'id', s.id, 'business_date', s.business_date, 'opening_amount', s.opening_amount::text,
      'status', s.status, 'opened_by', s.opened_by, 'opened_by_name', coalesce(op.name, ''),
      'opened_at', s.opened_at, 'closed_by', s.closed_by,
      'closed_by_name', coalesce(cp.name, ''), 'closed_at', s.closed_at
    ),
    'movements', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id', m.id, 'direction', m.direction, 'method', m.method, 'amount', m.amount::text,
      'concept', m.concept, 'actor_id', m.actor_id, 'actor_name', coalesce(mp.name, ''), 'created_at', m.created_at
    ) ORDER BY m.created_at, m.id) FROM public.cash_movements m
      LEFT JOIN public.user_profiles mp ON mp.auth_user_id = m.actor_id WHERE m.session_id = s.id), '[]'::jsonb),
    'closure', CASE WHEN c.session_id IS NULL THEN NULL ELSE jsonb_build_object(
      'closed_by', c.closed_by, 'closed_by_name', coalesce(cp.name, ''), 'closed_at', c.closed_at,
      'credit_sales_total', c.credit_sales_total::text, 'annulments_by_method', c.annulments_by_method,
      'reason', c.reason,
      'counts', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'method', mc.method, 'expected_amount', mc.expected_amount::text,
        'verified_amount', mc.verified_amount::text, 'difference', mc.difference::text
      ) ORDER BY mc.method) FROM public.cash_session_method_counts mc WHERE mc.session_id = s.id), '[]'::jsonb)
    ) END
  ) INTO v_result
  FROM public.cash_sessions s
  LEFT JOIN public.user_profiles op ON op.auth_user_id = s.opened_by
  LEFT JOIN public.user_profiles cp ON cp.auth_user_id = s.closed_by
  LEFT JOIN public.cash_session_closures c ON c.session_id = s.id
  WHERE s.id = p_session_id;
  IF v_result IS NULL THEN RAISE EXCEPTION 'cash_session_not_found' USING ERRCODE = 'P0002'; END IF;
  RETURN v_result;
END
$function$;

REVOKE ALL ON FUNCTION private.cash_expected_by_method(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.post_cash_movement(jsonb), public.close_cash_session(jsonb),
  public.get_cash_session_detail(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.post_cash_movement(jsonb), public.close_cash_session(jsonb),
  public.get_cash_session_detail(uuid) TO authenticated;

COMMIT;
