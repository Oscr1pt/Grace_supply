-- Ejecutar solo tras confirmar las cinco bajas Auth y verificar el destino.
BEGIN;
SET LOCAL lock_timeout = '5s';
DO $$
DECLARE
  table_name text;
BEGIN
  IF (SELECT count(*) FROM auth.users) <> 1
     OR (SELECT count(*) FROM public.user_profiles) <> 1
     OR NOT EXISTS (
       SELECT 1 FROM public.user_profiles p
       JOIN auth.users u ON u.id = p.auth_user_id
       JOIN public.settings s ON s.tax_policy_approved_by = u.id
       WHERE p.username = 'CtOscar' AND p.role = 'admin' AND p.active
         AND s.tax_policy_approved AND u.deleted_at IS NULL
     ) THEN
    RAISE EXCEPTION 'La verificación de Auth y política tributaria no pasó';
  END IF;
  FOREACH table_name IN ARRAY ARRAY[
    'payment_reversals', 'financial_compensations', 'financial_audit_events',
    'inventory_tax_classification_audit', 'credit_payments', 'client_credits',
    'supplier_credits', 'sale_lines', 'purchase_lines', 'sales', 'purchases',
    'expenses', 'business_operations', 'inventory', 'clients', 'suppliers'
  ] LOOP
    EXECUTE format('DROP TRIGGER grace_delivery_qa_write_guard ON public.%I', table_name);
  END LOOP;
END $$;
DROP FUNCTION private.grace_delivery_qa_write_guard() RESTRICT;
COMMIT;
