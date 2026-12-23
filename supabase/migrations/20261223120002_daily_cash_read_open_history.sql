-- Daily shared cash close: authorized status, opening, and paginated history.
BEGIN;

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
  ORDER BY (s.status = 'open') DESC, s.business_date DESC
  LIMIT 1;
  RETURN jsonb_build_object('enabled', v_enabled, 'business_date', v_date, 'session', v_session);
END
$function$;

CREATE OR REPLACE FUNCTION public.open_cash_session(p_request jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE
  v_actor uuid := private.require_business_permission('cash');
  v_enabled boolean;
  v_amount_text text;
  v_amount numeric(14,2);
  v_date date := timezone('America/Santo_Domingo', clock_timestamp())::date;
  v_operation uuid;
  v_previous jsonb;
  v_session uuid;
  v_result jsonb;
BEGIN
  IF p_request IS NULL OR jsonb_typeof(p_request) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'invalid_cash_open_request' USING ERRCODE = '22023';
  END IF;
  SELECT cash_control_enabled INTO STRICT v_enabled FROM public.settings
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  IF NOT v_enabled THEN RAISE EXCEPTION 'cash_control_disabled' USING ERRCODE = '55000'; END IF;
  v_amount_text := p_request->>'opening_amount';
  IF v_amount_text IS NULL OR v_amount_text !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' THEN
    RAISE EXCEPTION 'invalid_cash_opening_amount' USING ERRCODE = '22023';
  END IF;
  v_amount := v_amount_text::numeric(14,2);
  SELECT operation_id, prior_result INTO v_operation, v_previous
    FROM private.reserve_business_operation(v_actor, 'cash_open', p_request);
  IF v_previous IS NOT NULL THEN RETURN v_previous; END IF;

  BEGIN
    INSERT INTO public.cash_sessions(business_date, opening_amount, opened_by, opened_operation_id)
    VALUES (v_date, v_amount, v_actor, v_operation)
    RETURNING id INTO v_session;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'cash_session_already_opened' USING ERRCODE = '23505';
  END;
  v_result := jsonb_build_object(
    'operation_id', v_operation, 'document_id', v_session, 'session_id', v_session,
    'business_date', v_date, 'status', 'open', 'opening_amount', v_amount::text,
    'total', v_amount::text
  );
  PERFORM private.finish_business_operation(v_operation, v_result);
  RETURN v_result;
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
      'items', coalesce((SELECT jsonb_agg(to_jsonb(page_row) ORDER BY page_row.business_date DESC, page_row.id DESC)
        FROM (SELECT * FROM filtered ORDER BY business_date DESC, id DESC LIMIT p_page_size OFFSET v_offset) page_row), '[]'::jsonb)
    )
  );
END
$function$;

REVOKE ALL ON FUNCTION public.get_cash_control_status(), public.open_cash_session(jsonb),
  public.list_cash_sessions(date, date, uuid, text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cash_control_status(), public.open_cash_session(jsonb),
  public.list_cash_sessions(date, date, uuid, text, text, integer, integer) TO authenticated;

COMMIT;
