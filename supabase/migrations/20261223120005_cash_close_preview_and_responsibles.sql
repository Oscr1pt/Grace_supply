BEGIN;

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
  SELECT coalesce(jsonb_object_agg(method, amount::text), '{}'::jsonb) INTO v_annulments
    FROM (
      SELECT a.method, sum(a.amount)::numeric(14,2) AS amount
        FROM public.cash_sessions cs
        JOIN public.financial_compensations fc
          ON fc.compensation_type = 'annulment' AND fc.original_type = 'sale'
         AND fc.occurred_at >= (cs.business_date::timestamp AT TIME ZONE 'America/Santo_Domingo')
         AND fc.occurred_at < ((cs.business_date + 1)::timestamp AT TIME ZONE 'America/Santo_Domingo')
        JOIN public.sales s ON s.id = fc.original_id
        JOIN public.sale_payment_allocations a ON a.sale_id = s.id
       WHERE cs.id = p_session_id
       GROUP BY a.method
    ) evidence;
  SELECT jsonb_agg(jsonb_build_object('method', method, 'expected_amount', expected_amount::text)
    ORDER BY method) INTO v_counts FROM private.cash_expected_by_method(p_session_id);
  RETURN jsonb_build_object('session_id', p_session_id, 'counts', coalesce(v_counts, '[]'::jsonb),
    'credit_sales_total', v_credit_total::text, 'annulments_by_method', v_annulments);
END
$function$;

CREATE OR REPLACE FUNCTION public.list_cash_session_responsibles()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public, private, auth
AS $function$
DECLARE v_items jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (private.has_permission('cash') OR private.is_active_admin()) THEN
    RAISE EXCEPTION 'cash_control_not_authorized' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', actors.actor_id, 'name', coalesce(up.name, ''))
    ORDER BY coalesce(up.name, ''), actors.actor_id), '[]'::jsonb)
    INTO v_items
    FROM (
      SELECT opened_by AS actor_id FROM public.cash_sessions
      UNION
      SELECT closed_by AS actor_id FROM public.cash_sessions WHERE closed_by IS NOT NULL
    ) actors
    LEFT JOIN public.user_profiles up ON up.auth_user_id = actors.actor_id;
  RETURN v_items;
END
$function$;

REVOKE ALL ON FUNCTION public.get_cash_session_close_preview(uuid), public.list_cash_session_responsibles() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_cash_session_close_preview(uuid), public.list_cash_session_responsibles() TO authenticated;

COMMIT;
