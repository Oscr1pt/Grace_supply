-- Restore audited expense posting without changing cash operations or authorization.

BEGIN;

ALTER TABLE public.business_operations
  DROP CONSTRAINT business_operations_operation_type_check,
  ADD CONSTRAINT business_operations_operation_type_check CHECK (operation_type IN (
    'sale', 'purchase', 'client_payment', 'supplier_payment', 'inventory_adjustment',
    'expense', 'financial_annulment', 'payment_reversal', 'cash_open', 'cash_movement', 'cash_close'
  ));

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

COMMIT;
