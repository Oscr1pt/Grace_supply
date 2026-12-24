-- Daily shared cash close: append-only session evidence and method counts.
-- Historical documents deliberately remain unassigned to a cash session.
BEGIN;

ALTER TABLE public.business_operations
  DROP CONSTRAINT business_operations_operation_type_check,
  ADD CONSTRAINT business_operations_operation_type_check CHECK (operation_type IN (
    'sale', 'purchase', 'client_payment', 'supplier_payment', 'inventory_adjustment',
    'expense', 'financial_annulment', 'payment_reversal', 'cash_open', 'cash_movement', 'cash_close'
  ));

CREATE TABLE public.cash_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_date date NOT NULL UNIQUE,
  opening_amount numeric(14,2) NOT NULL CHECK (opening_amount BETWEEN 0 AND 999999999999.99),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  opened_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  opened_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  closed_by uuid REFERENCES auth.users(id) ON DELETE RESTRICT,
  closed_at timestamptz,
  opened_operation_id uuid NOT NULL UNIQUE REFERENCES public.business_operations(id) ON DELETE RESTRICT,
  CHECK ((status = 'open' AND closed_by IS NULL AND closed_at IS NULL)
    OR (status = 'closed' AND closed_by IS NOT NULL AND closed_at IS NOT NULL))
);

CREATE UNIQUE INDEX cash_sessions_single_open_idx
  ON public.cash_sessions ((status)) WHERE status = 'open';
CREATE INDEX cash_sessions_history_idx
  ON public.cash_sessions (business_date DESC, id DESC);

CREATE TABLE public.cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.cash_sessions(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('entrada', 'salida')),
  method text NOT NULL CHECK (method IN ('efectivo', 'tarjeta', 'transferencia', 'otro', 'cheque')),
  amount numeric(14,2) NOT NULL CHECK (amount BETWEEN 0.01 AND 999999999999.99),
  concept text NOT NULL CHECK (length(btrim(concept)) BETWEEN 1 AND 240),
  actor_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL UNIQUE REFERENCES public.business_operations(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX cash_movements_session_created_idx
  ON public.cash_movements (session_id, created_at, id);

CREATE TABLE public.cash_session_closures (
  session_id uuid PRIMARY KEY REFERENCES public.cash_sessions(id) ON DELETE RESTRICT,
  operation_id uuid NOT NULL UNIQUE REFERENCES public.business_operations(id) ON DELETE RESTRICT,
  closed_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  closed_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  credit_sales_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit_sales_total BETWEEN 0 AND 999999999999.99),
  annulments_by_method jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(annulments_by_method) = 'object'),
  reason text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 500)
);

CREATE TABLE public.cash_session_method_counts (
  session_id uuid NOT NULL REFERENCES public.cash_session_closures(session_id) ON DELETE RESTRICT,
  method text NOT NULL CHECK (method IN ('efectivo', 'tarjeta', 'transferencia', 'otro', 'cheque')),
  expected_amount numeric(14,2) NOT NULL CHECK (expected_amount BETWEEN -999999999999.99 AND 999999999999.99),
  verified_amount numeric(14,2) NOT NULL CHECK (verified_amount BETWEEN 0 AND 999999999999.99),
  difference numeric(14,2) GENERATED ALWAYS AS ((verified_amount - expected_amount)::numeric(14,2)) STORED,
  PRIMARY KEY (session_id, method)
);

ALTER TABLE public.sales
  ADD COLUMN cash_session_id uuid REFERENCES public.cash_sessions(id) ON DELETE RESTRICT;
ALTER TABLE public.credit_payments
  ADD COLUMN cash_session_id uuid REFERENCES public.cash_sessions(id) ON DELETE RESTRICT;
ALTER TABLE public.payment_reversals
  ADD COLUMN cash_session_id uuid REFERENCES public.cash_sessions(id) ON DELETE RESTRICT;
CREATE INDEX sales_cash_session_idx ON public.sales (cash_session_id, created_at) WHERE cash_session_id IS NOT NULL;
CREATE INDEX credit_payments_cash_session_idx ON public.credit_payments (cash_session_id, created_at) WHERE cash_session_id IS NOT NULL;
CREATE INDEX payment_reversals_cash_session_idx ON public.payment_reversals (cash_session_id, occurred_at) WHERE cash_session_id IS NOT NULL;

ALTER TABLE public.cash_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_session_closures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_session_method_counts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cash_sessions, public.cash_movements,
  public.cash_session_closures, public.cash_session_method_counts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.cash_sessions, public.cash_movements,
  public.cash_session_closures, public.cash_session_method_counts TO authenticated;
GRANT ALL ON public.cash_sessions, public.cash_movements,
  public.cash_session_closures, public.cash_session_method_counts TO service_role;

CREATE POLICY cash_sessions_read ON public.cash_sessions FOR SELECT TO authenticated
  USING (private.has_permission('cash') OR private.is_active_admin());
CREATE POLICY cash_movements_read ON public.cash_movements FOR SELECT TO authenticated
  USING (private.has_permission('cash') OR private.is_active_admin());
CREATE POLICY cash_closures_read ON public.cash_session_closures FOR SELECT TO authenticated
  USING (private.has_permission('cash') OR private.is_active_admin());
CREATE POLICY cash_method_counts_read ON public.cash_session_method_counts FOR SELECT TO authenticated
  USING (private.has_permission('cash') OR private.is_active_admin());

CREATE OR REPLACE FUNCTION private.guard_cash_session_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, auth
AS $function$
BEGIN
  IF auth.role() = 'service_role' THEN
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'cash_session_evidence_is_append_only' USING ERRCODE = '42501';
  END IF;
  IF OLD.status <> 'open' OR NEW.status <> 'closed'
    OR NEW.id IS DISTINCT FROM OLD.id
    OR NEW.business_date IS DISTINCT FROM OLD.business_date
    OR NEW.opening_amount IS DISTINCT FROM OLD.opening_amount
    OR NEW.opened_by IS DISTINCT FROM OLD.opened_by
    OR NEW.opened_at IS DISTINCT FROM OLD.opened_at
    OR NEW.opened_operation_id IS DISTINCT FROM OLD.opened_operation_id
    OR NEW.closed_by IS NULL OR NEW.closed_at IS NULL THEN
    RAISE EXCEPTION 'cash_session_transition_invalid' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER cash_sessions_transition_guard
  BEFORE UPDATE OR DELETE ON public.cash_sessions
  FOR EACH ROW EXECUTE FUNCTION private.guard_cash_session_update();

CREATE OR REPLACE FUNCTION private.guard_cash_append_only()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, auth
AS $function$
BEGIN
  IF auth.role() = 'service_role' AND TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF auth.role() = 'service_role' THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'cash_session_evidence_is_append_only' USING ERRCODE = '42501';
END
$function$;

CREATE TRIGGER cash_movements_append_only
  BEFORE UPDATE OR DELETE ON public.cash_movements
  FOR EACH ROW EXECUTE FUNCTION private.guard_cash_append_only();
CREATE TRIGGER cash_closures_append_only
  BEFORE UPDATE OR DELETE ON public.cash_session_closures
  FOR EACH ROW EXECUTE FUNCTION private.guard_cash_append_only();
CREATE TRIGGER cash_method_counts_append_only
  BEFORE UPDATE OR DELETE ON public.cash_session_method_counts
  FOR EACH ROW EXECUTE FUNCTION private.guard_cash_append_only();

CREATE OR REPLACE FUNCTION private.guard_cash_control_flag()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $function$
BEGIN
  IF OLD.cash_control_enabled AND NOT NEW.cash_control_enabled
    AND EXISTS (SELECT 1 FROM public.cash_sessions WHERE status = 'open') THEN
    RAISE EXCEPTION 'cash_session_must_close_before_disabling_control' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$function$;

CREATE TRIGGER settings_cash_control_guard
  BEFORE UPDATE OF cash_control_enabled ON public.settings
  FOR EACH ROW EXECUTE FUNCTION private.guard_cash_control_flag();

CREATE OR REPLACE FUNCTION private.audit_business_operation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, private
AS $function$
DECLARE v_type text; v_entity text; v_id uuid; v_details jsonb := '{}'::jsonb;
BEGIN
  IF OLD.result IS NULL AND NEW.result IS NOT NULL THEN
    v_type := NEW.operation_type;
    v_entity := CASE v_type
      WHEN 'sale' THEN 'sale' WHEN 'purchase' THEN 'purchase'
      WHEN 'client_payment' THEN 'client_credit' WHEN 'supplier_payment' THEN 'supplier_credit'
      WHEN 'inventory_adjustment' THEN 'inventory' WHEN 'expense' THEN 'expense'
      WHEN 'cash_open' THEN 'cash_session' WHEN 'cash_movement' THEN 'cash_session'
      WHEN 'cash_close' THEN 'cash_session' ELSE 'financial_document' END;
    v_id := CASE v_type
      WHEN 'sale' THEN nullif(NEW.result->>'sale_id','')::uuid
      WHEN 'purchase' THEN nullif(NEW.result->>'purchase_id','')::uuid
      WHEN 'expense' THEN nullif(NEW.result->>'expense_id','')::uuid
      WHEN 'client_payment' THEN nullif(NEW.result->>'credit_id','')::uuid
      WHEN 'supplier_payment' THEN nullif(NEW.result->>'credit_id','')::uuid
      WHEN 'inventory_adjustment' THEN nullif(NEW.result->>'item_id','')::uuid
      ELSE nullif(NEW.result->>'document_id','')::uuid END;
    IF v_id IS NULL THEN RAISE EXCEPTION 'financial_audit_entity_required' USING ERRCODE='23514'; END IF;
    v_details := jsonb_strip_nulls(jsonb_build_object(
      'amount', coalesce(NEW.result->>'total', NEW.result->>'amount'), 'payment_id', NEW.result->>'payment_id',
      'delta', NEW.result->>'delta', 'previous_quantity', NEW.result->>'previous_quantity',
      'quantity', NEW.result->>'quantity', 'reason', NEW.result->>'reason',
      'compensation_id', NEW.result->>'compensation_id'));
    IF v_details::text ~* '(password|token|secret|email|username)' THEN
      RAISE EXCEPTION 'sensitive_audit_data_rejected' USING ERRCODE='23514';
    END IF;
    INSERT INTO public.financial_audit_events(operation_id,actor_id,event_type,entity_type,entity_id,details)
      VALUES(NEW.id,NEW.actor_id,v_type,v_entity,v_id,v_details);
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION private.guard_cash_session_update(), private.guard_cash_append_only(),
  private.guard_cash_control_flag() FROM PUBLIC, anon, authenticated;

COMMIT;
