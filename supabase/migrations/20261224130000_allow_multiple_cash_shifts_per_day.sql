-- Allow successive shifts on the same local business date without changing prior evidence.
BEGIN;

-- The existing partial UNIQUE index cash_sessions_single_open_idx remains the
-- global concurrency guard. Session, closure and operation IDs keep their existing constraints.
ALTER TABLE public.cash_sessions DROP CONSTRAINT cash_sessions_business_date_key;
DROP INDEX public.cash_sessions_history_idx;
CREATE INDEX cash_sessions_history_idx
  ON public.cash_sessions (business_date DESC, opened_at DESC, id DESC);

-- Informational only. Assign an annulment to the interval in which it occurred;
-- do not count it again in a later shift or recalculate historical closures.
CREATE FUNCTION private.cash_turn_annulments(p_session_id uuid, p_before timestamptz)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = pg_catalog
AS $function$
  SELECT coalesce(jsonb_object_agg(method, amount::text), '{}'::jsonb)
  FROM (
    SELECT a.method, sum(a.amount)::numeric(14,2) AS amount
    FROM public.cash_sessions cs
    JOIN public.financial_compensations fc
      ON fc.original_type = 'sale' AND fc.compensation_type = 'annulment'
     AND fc.occurred_at >= cs.opened_at
     AND fc.occurred_at < p_before
    JOIN public.sale_payment_allocations a ON a.sale_id = fc.original_id
    WHERE cs.id = p_session_id
    GROUP BY a.method
  ) evidence;
$function$;

REVOKE ALL ON FUNCTION private.cash_turn_annulments(uuid, timestamptz) FROM PUBLIC, anon, authenticated;


CREATE OR REPLACE FUNCTION public.get_cash_control_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_enabled boolean;
  v_date date := timezone('America/Santo_Domingo', statement_timestamp())::date;
  v_session jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (private.has_permission('cash') OR private.is_active_admin()) THEN
    RAISE EXCEPTION 'cash_control_not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT cash_control_enabled INTO STRICT v_enabled FROM public.settings
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  SELECT jsonb_build_object(
    'id', s.id, 'business_date', s.business_date, 'opening_amount', s.opening_amount::text,
    'status', s.status, 'opened_by', s.opened_by, 'opened_by_name', coalesce(op.name, ''),
    'opened_at', s.opened_at, 'closed_by', s.closed_by, 'closed_by_name', coalesce(cp.name, ''),
    'closed_at', s.closed_at
  ) INTO v_session
  FROM public.cash_sessions s
  LEFT JOIN public.user_profiles op ON op.auth_user_id = s.opened_by
  LEFT JOIN public.user_profiles cp ON cp.auth_user_id = s.closed_by
  WHERE s.status = 'open' OR s.business_date = v_date
  ORDER BY (s.status = 'open') DESC, s.business_date DESC, s.opened_at DESC, s.id DESC
  LIMIT 1;
  RETURN jsonb_build_object('enabled', v_enabled, 'business_date', v_date, 'session', v_session);
END
$function$;

CREATE OR REPLACE FUNCTION public.list_cash_sessions(
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_responsible uuid DEFAULT NULL,
  p_status text DEFAULT NULL,
  p_result text DEFAULT NULL,
  p_page integer DEFAULT 1,
  p_page_size integer DEFAULT 20
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE v_offset integer;
BEGIN
  IF auth.uid() IS NULL OR NOT (private.has_permission('cash') OR private.is_active_admin()) THEN
    RAISE EXCEPTION 'cash_control_not_authorized' USING ERRCODE = '42501';
  END IF;
  IF p_page IS NULL OR p_page < 1 OR p_page > 1000000
    OR p_page_size IS NULL OR p_page_size < 1 OR p_page_size > 100 THEN
    RAISE EXCEPTION 'invalid_cash_history_page' USING ERRCODE = '22023';
  END IF;
  IF (p_from IS NULL) <> (p_to IS NULL) OR (p_from IS NOT NULL AND p_from > p_to) THEN
    RAISE EXCEPTION 'invalid_cash_history_dates' USING ERRCODE = '22023';
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('open', 'closed') THEN
    RAISE EXCEPTION 'invalid_cash_history_status' USING ERRCODE = '22023';
  END IF;
  IF p_result IS NOT NULL AND p_result NOT IN ('sin_diferencias', 'con_diferencias') THEN
    RAISE EXCEPTION 'invalid_cash_history_result' USING ERRCODE = '22023';
  END IF;
  v_offset := (p_page - 1) * p_page_size;

  RETURN (
    WITH filtered AS (
      SELECT s.id, s.business_date, s.opening_amount::text AS opening_amount, s.status,
        s.opened_by, coalesce(op.name, '') AS opened_by_name, s.opened_at,
        s.closed_by, coalesce(cp.name, '') AS closed_by_name, s.closed_at,
        c.reason, c.credit_sales_total::text AS credit_sales_total,
        c.annulments_by_method,
        coalesce((SELECT jsonb_agg(jsonb_build_object(
          'method', mc.method, 'expected_amount', mc.expected_amount::text,
          'verified_amount', mc.verified_amount::text, 'difference', mc.difference::text
        ) ORDER BY mc.method) FROM public.cash_session_method_counts mc WHERE mc.session_id = s.id), '[]'::jsonb) AS counts,
        EXISTS (SELECT 1 FROM public.cash_session_method_counts mc
          WHERE mc.session_id = s.id AND mc.difference <> 0) AS has_difference
      FROM public.cash_sessions s
      LEFT JOIN public.user_profiles op ON op.auth_user_id = s.opened_by
      LEFT JOIN public.user_profiles cp ON cp.auth_user_id = s.closed_by
      LEFT JOIN public.cash_session_closures c ON c.session_id = s.id
      WHERE (p_from IS NULL OR s.business_date >= p_from)
        AND (p_to IS NULL OR s.business_date <= p_to)
        AND (p_responsible IS NULL OR s.opened_by = p_responsible OR s.closed_by = p_responsible)
        AND (p_status IS NULL OR s.status = p_status)
        AND (p_result IS NULL OR (s.status = 'closed' AND
          ((p_result = 'con_diferencias' AND EXISTS (
            SELECT 1 FROM public.cash_session_method_counts mc
             WHERE mc.session_id = s.id AND mc.difference <> 0))
           OR (p_result = 'sin_diferencias' AND NOT EXISTS (
            SELECT 1 FROM public.cash_session_method_counts mc
             WHERE mc.session_id = s.id AND mc.difference <> 0)))))
    )
    SELECT jsonb_build_object(
      'page', p_page, 'page_size', p_page_size,
      'total_count', (SELECT count(*) FROM filtered),
      'items', coalesce((SELECT jsonb_agg(to_jsonb(page_row) ORDER BY page_row.business_date DESC, page_row.opened_at DESC, page_row.id DESC)
        FROM (SELECT * FROM filtered ORDER BY business_date DESC, opened_at DESC, id DESC LIMIT p_page_size OFFSET v_offset) page_row), '[]'::jsonb)
    )
  );
END
$function$;

CREATE OR REPLACE FUNCTION public.get_cash_session_close_preview(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_credit_total numeric(14,2);
  v_annulments jsonb;
  v_counts jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (private.has_permission('cash') OR private.is_active_admin()) THEN
    RAISE EXCEPTION 'cash_control_not_authorized' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cash_sessions WHERE id = p_session_id AND status = 'open') THEN
    RAISE EXCEPTION 'cash_session_not_open' USING ERRCODE = '55000';
  END IF;
  SELECT coalesce(sum(a.amount), 0)::numeric(14,2) INTO v_credit_total
    FROM public.sales s JOIN public.sale_payment_allocations a ON a.sale_id = s.id
   WHERE s.cash_session_id = p_session_id AND a.method = 'credito';
  v_annulments := private.cash_turn_annulments(p_session_id, statement_timestamp());

  SELECT jsonb_agg(jsonb_build_object('method', method, 'expected_amount', expected_amount::text)
    ORDER BY method) INTO v_counts FROM private.cash_expected_by_method(p_session_id);
  RETURN jsonb_build_object('session_id', p_session_id, 'counts', coalesce(v_counts, '[]'::jsonb),
    'credit_sales_total', v_credit_total::text, 'annulments_by_method', v_annulments);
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

  v_annulments := private.cash_turn_annulments(v_session.id, v_closed_at);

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

COMMIT;
