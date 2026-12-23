BEGIN;

DO $setup$
DECLARE
  v_admin uuid;
  v_client uuid;
  v_supplier uuid;
  v_purchase uuid;
  v_supplier_credit uuid;
  v_item uuid;
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles WHERE role = 'admin' AND active LIMIT 1;
  INSERT INTO public.clients(name) VALUES ('QA caja crédito cliente') RETURNING id INTO v_client;
  INSERT INTO public.suppliers(name) VALUES ('QA caja crédito proveedor') RETURNING id INTO v_supplier;
  INSERT INTO public.purchases(supplier, supplier_id, description, quantity, unit_cost, total, payment_type)
  VALUES ('QA caja crédito proveedor', v_supplier, 'Compra sintética', 1, 40, 40, 'credito') RETURNING id INTO v_purchase;
  INSERT INTO public.supplier_credits(purchase_id, supplier_id, supplier_name, invoice_no, total, paid, balance, status)
  VALUES (v_purchase, v_supplier, 'QA caja crédito proveedor', 'QA-CASH-SUP-01', 40, 0, 40, 'pendiente')
  RETURNING id INTO v_supplier_credit;
  INSERT INTO public.inventory(sku, kind, name, category, price, quantity, tax_classification)
  VALUES ('QA-CASH-CREDIT-20261223', 'product', 'Producto crédito QA', 'otro', 100, 0, 'exento')
  RETURNING id INTO v_item;
  PERFORM set_config('qa.cash.credit.admin', v_admin::text, true);
  PERFORM set_config('qa.cash.credit.client', v_client::text, true);
  PERFORM set_config('qa.cash.credit.supplier_credit', v_supplier_credit::text, true);
  PERFORM set_config('qa.cash.credit.item', v_item::text, true);
  UPDATE public.settings SET cash_control_enabled = true
   WHERE id = '00000000-0000-0000-0000-000000000001'::uuid;
END
$setup$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role', 'authenticated', true);

DO $operations$
DECLARE
  v_admin uuid := current_setting('qa.cash.credit.admin')::uuid;
  v_client uuid := current_setting('qa.cash.credit.client')::uuid;
  v_supplier_credit uuid := current_setting('qa.cash.credit.supplier_credit')::uuid;
  v_item uuid := current_setting('qa.cash.credit.item')::uuid;
  v_session jsonb;
  v_sale jsonb;
  v_client_payment jsonb;
  v_supplier_payment jsonb;
  v_reversal jsonb;
  v_payment_session uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  PERFORM public.adjust_inventory(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000301',
    'item_id', v_item, 'delta', 2, 'reason', 'Stock sintético'));
  v_session := public.open_cash_session(jsonb_build_object(
    'idempotency_key', 'dca50000-0000-4000-8000-000000000302', 'opening_amount', '100.00'));
  v_sale := public.post_sale(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000303',
    'client_id', v_client, 'payment_type', 'credito', 'due_date', current_date + 30,
    'payment_allocations', jsonb_build_array(jsonb_build_object('method', 'credito', 'amount', '100.00')),
    'lines', jsonb_build_array(jsonb_build_object('item_id', v_item, 'quantity', 1, 'expected_unit_price', '100.00'))));
  IF (SELECT cash_session_id FROM public.sales WHERE id = (v_sale->>'sale_id')::uuid)
    IS DISTINCT FROM (v_session->>'session_id')::uuid THEN
    RAISE EXCEPTION 'credit_sale_not_linked_to_session';
  END IF;

  v_client_payment := public.post_credit_payment(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000304',
    'credit_type', 'client', 'credit_id', v_sale->>'client_credit_id', 'amount', '30.00', 'method', 'transferencia'));
  v_supplier_payment := public.post_credit_payment(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000305',
    'credit_type', 'supplier', 'credit_id', v_supplier_credit, 'amount', '20.00', 'method', 'efectivo'));
  SELECT cash_session_id INTO STRICT v_payment_session FROM public.credit_payments WHERE id = (v_client_payment->>'payment_id')::uuid;
  IF v_payment_session IS DISTINCT FROM (v_session->>'session_id')::uuid
    OR (SELECT cash_session_id FROM public.credit_payments WHERE id = (v_supplier_payment->>'payment_id')::uuid)
      IS DISTINCT FROM (v_session->>'session_id')::uuid THEN
    RAISE EXCEPTION 'credit_payment_not_linked_to_open_session';
  END IF;

  v_reversal := public.reverse_credit_payment(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000306',
    'payment_id', v_client_payment->>'payment_id', 'reason', 'Reversión sintética QA'));
  IF (SELECT cash_session_id FROM public.payment_reversals WHERE payment_id = (v_client_payment->>'payment_id')::uuid)
    IS DISTINCT FROM (v_session->>'session_id')::uuid
    OR (SELECT balance FROM public.client_credits WHERE id = (v_sale->>'client_credit_id')::uuid) <> 100.00 THEN
    RAISE EXCEPTION 'credit_reversal_not_linked_or_balance_not_restored';
  END IF;
  PERFORM set_config('qa.cash.credit.session_id', v_session->>'session_id', true);
  PERFORM set_config('qa.cash.credit.supplier_payment_id', v_supplier_payment->>'payment_id', true);
  PERFORM set_config('qa.cash.credit.client_credit_id', v_sale->>'client_credit_id', true);
END
$operations$;

RESET ROLE;
DO $close_check$
DECLARE
  v_session uuid := current_setting('qa.cash.credit.session_id')::uuid;
  v_counts jsonb := jsonb_build_array(
    jsonb_build_object('method', 'efectivo', 'verified_amount', '80.00'),
    jsonb_build_object('method', 'tarjeta', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'transferencia', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'otro', 'verified_amount', '0.00'),
    jsonb_build_object('method', 'cheque', 'verified_amount', '0.00'));
  v_expected record;
  v_result jsonb;
BEGIN
  SELECT * INTO STRICT v_expected FROM private.cash_expected_by_method(v_session) WHERE method = 'efectivo';
  IF v_expected.expected_amount <> 80.00 THEN RAISE EXCEPTION 'supplier_payment_sign_incorrect'; END IF;
  SELECT * INTO STRICT v_expected FROM private.cash_expected_by_method(v_session) WHERE method = 'transferencia';
  IF v_expected.expected_amount <> 0.00 THEN RAISE EXCEPTION 'client_payment_reversal_not_net_zero'; END IF;
  v_result := public.close_cash_session(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000307',
    'session_id', v_session, 'counts', v_counts, 'reason', 'Diferencia documentada sintética'));
  IF v_result->>'status' <> 'closed' OR (v_result->>'credit_sales_total')::numeric <> 100.00 THEN
    RAISE EXCEPTION 'credit_total_not_informational_in_close';
  END IF;
END
$close_check$;

SET LOCAL ROLE authenticated;
DO $closed_payment_check$
DECLARE
  v_admin uuid := current_setting('qa.cash.credit.admin')::uuid;
  v_credit uuid := current_setting('qa.cash.credit.client_credit_id')::uuid;
  v_error text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', v_admin::text, true);
  BEGIN
    PERFORM public.post_credit_payment(jsonb_build_object('idempotency_key', 'dca50000-0000-4000-8000-000000000308',
      'credit_type', 'client', 'credit_id', v_credit, 'amount', '5.00', 'method', 'efectivo'));
    RAISE EXCEPTION 'credit_payment_after_close_was_allowed';
  EXCEPTION WHEN object_not_in_prerequisite_state THEN
    IF SQLERRM <> 'cash_session_not_open' THEN RAISE; END IF;
  END;
  IF (SELECT paid FROM public.client_credits WHERE id = v_credit) <> 0 THEN
    RAISE EXCEPTION 'rejected_post_close_payment_changed_credit';
  END IF;
END
$closed_payment_check$;

RESET ROLE;
ROLLBACK;
