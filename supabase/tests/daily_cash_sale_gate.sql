BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_client uuid;
  v_item uuid;
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles
   WHERE role = 'admin' AND active LIMIT 1;
  INSERT INTO public.clients(name) VALUES ('QA caja venta sintética') RETURNING id INTO v_client;
  INSERT INTO public.inventory(sku, kind, name, category, price, quantity, tax_classification)
  VALUES ('QA-CASH-GATE-20261223', 'product', 'Producto QA caja', 'otro', 100, 0, 'exento')
  RETURNING id INTO v_item;
  PERFORM set_config('qa.cash.gate.admin', v_admin::text, true);
  PERFORM set_config('qa.cash.gate.client', v_client::text, true);
  PERFORM set_config('qa.cash.gate.item', v_item::text, true);
  UPDATE public.settings SET cash_control_enabled = false
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
END
$setup$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

DO $checks$
DECLARE
  v_admin uuid := current_setting('qa.cash.gate.admin')::uuid;
  v_client uuid := current_setting('qa.cash.gate.client')::uuid;
  v_item uuid := current_setting('qa.cash.gate.item')::uuid;
  v_request jsonb;
  v_result jsonb;
  v_retry jsonb;
  v_session jsonb;
  v_before integer;
  v_sales_before bigint;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM public.adjust_inventory(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000200',
    'item_id', v_item, 'delta', 4, 'reason', 'Stock sintético de prueba'));
  v_request := jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000201',
    'client_id', v_client, 'payment_type', 'contado',
    'lines', jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1, 'expected_unit_price', '100.00')));
  SELECT count(*) INTO v_sales_before FROM public.sales;

  v_result := public.post_sale(v_request);
  IF NOT (v_result ? 'sale_id') OR EXISTS (SELECT 1 FROM public.sales WHERE id = (v_result->>'sale_id')::uuid AND cash_session_id IS NOT NULL)
    OR v_result ? 'cash_session_id' THEN
    RAISE EXCEPTION 'cash_disabled_sale_contract_changed';
  END IF;
  SELECT quantity INTO v_before FROM public.inventory WHERE id = v_item;
  PERFORM set_config('qa.cash.gate.sales_before', (v_sales_before + 1)::text, true);
END
$checks$
;

RESET ROLE;
UPDATE public.settings SET cash_control_enabled = true
 WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
SET LOCAL ROLE authenticated;

DO $enabled_checks$
DECLARE
  v_admin uuid := current_setting('qa.cash.gate.admin')::uuid;
  v_client uuid := current_setting('qa.cash.gate.client')::uuid;
  v_item uuid := current_setting('qa.cash.gate.item')::uuid;
  v_sales_before bigint := current_setting('qa.cash.gate.sales_before')::bigint;
  v_request jsonb := jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000201',
    'client_id', current_setting('qa.cash.gate.client')::uuid, 'payment_type', 'contado',
    'lines', jsonb_build_array(jsonb_build_object('item_id', current_setting('qa.cash.gate.item')::uuid,
      'quantity', 1, 'expected_unit_price', '100.00')));
  v_result jsonb;
  v_retry jsonb;
  v_session jsonb;
  v_before integer;
  v_session_id uuid;
  v_close jsonb;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  SELECT quantity INTO v_before FROM public.inventory WHERE id = v_item;
  BEGIN
    PERFORM public.post_sale(jsonb_set(v_request, '{idempotency_key}', '"dca50000-0000-4000-8000-000000000202"'::jsonb));
    RAISE EXCEPTION 'sale_without_open_cash_session_was_allowed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'cash_session_not_open' THEN RAISE; END IF;
  END;
  IF (SELECT quantity FROM public.inventory WHERE id = v_item) <> v_before
    OR (SELECT count(*) FROM public.sales) <> v_sales_before THEN
    RAISE EXCEPTION 'rejected_sale_changed_financial_or_stock_state';
  END IF;

  v_session := public.open_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000203', 'opening_amount', '0.00'));
  v_session_id := (v_session->>'session_id')::uuid;
  v_request := v_request || jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000204',
    'payment_allocations', jsonb_build_array(
      jsonb_build_object('method', 'efectivo', 'amount', '40.00'),
      jsonb_build_object('method', 'tarjeta', 'amount', '60.00')));
  v_result := public.post_sale(v_request);
  v_retry := public.post_sale(v_request);
  IF v_result->>'sale_id' IS DISTINCT FROM v_retry->>'sale_id'
    OR (SELECT cash_session_id FROM public.sales WHERE id = (v_result->>'sale_id')::uuid)
      IS DISTINCT FROM (v_session->>'session_id')::uuid
    OR (SELECT quantity FROM public.inventory WHERE id = v_item) <> v_before - 1 THEN
    RAISE EXCEPTION 'sale_not_atomically_linked_or_idempotent';
  END IF;

  v_close := public.close_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000205',
    'session_id', v_session_id,
    'counts', jsonb_build_array(
      jsonb_build_object('method', 'efectivo', 'verified_amount', '40.00'),
      jsonb_build_object('method', 'tarjeta', 'verified_amount', '60.00'),
      jsonb_build_object('method', 'transferencia', 'verified_amount', '0.00'),
      jsonb_build_object('method', 'otro', 'verified_amount', '0.00'),
      jsonb_build_object('method', 'cheque', 'verified_amount', '0.00'))));
  IF v_close->>'status' IS DISTINCT FROM 'closed'
    OR (SELECT count(*) FROM public.cash_session_method_counts
        WHERE session_id = v_session_id AND difference = 0) <> 5 THEN
    RAISE EXCEPTION 'mixed_sale_did_not_close_without_difference';
  END IF;

  BEGIN
    PERFORM public.post_sale(v_request || jsonb_build_object(
      'idempotency_key', 'dca50000-0000-4000-8000-000000000206'));
    RAISE EXCEPTION 'sale_after_close_was_allowed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'cash_session_not_open' THEN RAISE; END IF;
  END;
  IF (SELECT quantity FROM public.inventory WHERE id = v_item) <> v_before - 1
    OR (SELECT count(*) FROM public.sales) <> v_sales_before + 1 THEN
    RAISE EXCEPTION 'post_close_rejection_changed_financial_or_stock_state';
  END IF;
END
$enabled_checks$;

RESET ROLE;
ROLLBACK;
