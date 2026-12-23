-- Assign new financial events to the current shared session only when opt-in is enabled.
BEGIN;

CREATE OR REPLACE FUNCTION private.lock_current_cash_session()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
DECLARE
  v_enabled boolean;
  v_session_id uuid;
BEGIN
  SELECT cash_control_enabled INTO STRICT v_enabled
    FROM public.settings WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
  IF NOT v_enabled THEN RETURN NULL; END IF;

  SELECT id INTO v_session_id
    FROM public.cash_sessions
   WHERE status = 'open'
     AND business_date = timezone('America/Santo_Domingo', clock_timestamp())::date
   FOR UPDATE;
  IF v_session_id IS NULL THEN
    RAISE EXCEPTION 'cash_session_not_open' USING ERRCODE = '55000';
  END IF;
  RETURN v_session_id;
END
$function$;

CREATE OR REPLACE FUNCTION private.assign_cash_session_to_financial_event()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  NEW.cash_session_id := private.lock_current_cash_session();
  RETURN NEW;
END
$function$;

CREATE TRIGGER sales_cash_session_gate
  BEFORE INSERT ON public.sales
  FOR EACH ROW EXECUTE FUNCTION private.assign_cash_session_to_financial_event();
CREATE TRIGGER credit_payments_cash_session_gate
  BEFORE INSERT ON public.credit_payments
  FOR EACH ROW EXECUTE FUNCTION private.assign_cash_session_to_financial_event();
CREATE TRIGGER payment_reversals_cash_session_gate
  BEFORE INSERT ON public.payment_reversals
  FOR EACH ROW EXECUTE FUNCTION private.assign_cash_session_to_financial_event();

REVOKE ALL ON FUNCTION private.lock_current_cash_session() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.assign_cash_session_to_financial_event() FROM PUBLIC, anon, authenticated;

COMMIT;
