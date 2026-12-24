BEGIN;

SELECT set_config('request.jwt.claim.sub', (
  SELECT auth_user_id::text FROM public.user_profiles WHERE role = 'admin' AND active LIMIT 1
), true);
SET LOCAL ROLE authenticated;

DO $test$
DECLARE
  v_date date := (clock_timestamp() AT TIME ZONE 'America/Santo_Domingo')::date;
  v_before numeric;
  v_request jsonb;
  v_expense jsonb;
  v_report jsonb;
BEGIN
  v_before := (public.get_business_report('month', v_date)->'metrics'->>'operatingExpenses')::numeric;
  v_request := jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'concept', 'QA registro de gasto',
    'category', 'otros', 'amount', '85.43', 'payment_method', 'efectivo',
    'beneficiary', 'QA local', 'date', v_date);
  v_expense := public.post_expense(v_request);
  IF public.post_expense(v_request) IS DISTINCT FROM v_expense THEN
    RAISE EXCEPTION 'expense replay returned another result';
  END IF;
  v_report := public.get_business_report('month', v_date);
  IF (v_report->'metrics'->>'operatingExpenses')::numeric IS DISTINCT FROM v_before + 85.43 THEN
    RAISE EXCEPTION 'posted expense missing or duplicated in Reportes';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.financial_audit_events
    WHERE operation_id = (v_expense->>'operation_id')::uuid
      AND event_type = 'expense' AND entity_type = 'expense'
      AND entity_id = (v_expense->>'expense_id')::uuid AND details->>'amount' = '85.43'
  ) THEN
    RAISE EXCEPTION 'expense audit missing or incorrect';
  END IF;
  PERFORM public.annul_financial_document(jsonb_build_object(
    'idempotency_key', gen_random_uuid(), 'document_type', 'expense',
    'document_id', v_expense->>'expense_id', 'reason', 'Prueba aislada de Reportes'));
  IF (public.get_business_report('month', v_date)->'metrics'->>'operatingExpenses')::numeric
      IS DISTINCT FROM v_before THEN
    RAISE EXCEPTION 'annulled expense still included in Reportes';
  END IF;
END
$test$;

RESET ROLE;
ROLLBACK;
