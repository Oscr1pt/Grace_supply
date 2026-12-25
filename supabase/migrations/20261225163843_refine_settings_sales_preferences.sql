BEGIN;

ALTER TABLE public.settings ADD COLUMN default_sales_customer_mode text NOT NULL DEFAULT 'occasional'
  CHECK (default_sales_customer_mode IN ('occasional', 'registered'));
GRANT UPDATE (default_sales_customer_mode) ON public.settings TO authenticated;

CREATE OR REPLACE VIEW public.sales_receipt_settings WITH (security_barrier = true) AS
  SELECT id, business_name, business_address, business_phone, tax_rate, currency,
    default_sales_customer_mode
  FROM public.settings
  WHERE private.has_permission('sales');

-- Serialize opening with updates to the flag. The existing settings trigger
-- checks for an open session after acquiring the same row's write lock.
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
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid
   FOR SHARE;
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

COMMIT;
