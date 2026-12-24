BEGIN;
DO $setup$
DECLARE v_admin uuid; v_client uuid; v_item uuid;
BEGIN
  SELECT auth_user_id INTO STRICT v_admin FROM public.user_profiles WHERE role='admin' AND active LIMIT 1;
  INSERT INTO public.clients(name) VALUES ('QA evidencia anulacion') RETURNING id INTO v_client;
  INSERT INTO public.inventory(sku,kind,name,category,price,quantity,tax_classification)
  VALUES ('QA-CASH-VOID-20261223','product','Producto QA anulacion','otro',50,0,'exento') RETURNING id INTO v_item;
  PERFORM set_config('qa.cash.void.admin',v_admin::text,true);
  PERFORM set_config('qa.cash.void.client',v_client::text,true);
  PERFORM set_config('qa.cash.void.item',v_item::text,true);
  UPDATE public.settings SET cash_control_enabled=true WHERE id='00000000-0000-0000-0000-000000000001'::uuid;
END
$setup$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.role','authenticated',true);
DO $checks$
DECLARE
  v_admin uuid:=current_setting('qa.cash.void.admin')::uuid;
  v_item uuid:=current_setting('qa.cash.void.item')::uuid;
  v_sale jsonb; v_session jsonb; v_close jsonb; v_next uuid;
BEGIN
  PERFORM set_config('request.jwt.claim.sub',v_admin::text,true);
  PERFORM public.adjust_inventory(jsonb_build_object('idempotency_key','dca50000-0000-4000-8000-000000000401',
    'item_id',v_item,'delta',1,'reason','Stock sintético'));
  v_session:=public.open_cash_session(jsonb_build_object('idempotency_key','dca50000-0000-4000-8000-000000000402','opening_amount','0.00'));
  v_sale:=public.post_sale(jsonb_build_object('idempotency_key','dca50000-0000-4000-8000-000000000403',
    'client_id',current_setting('qa.cash.void.client')::uuid,'payment_type','contado',
    'lines',jsonb_build_array(jsonb_build_object('item_id',v_item,'quantity',1,'expected_unit_price','50.00'))));
  PERFORM public.annul_financial_document(jsonb_build_object('idempotency_key','dca50000-0000-4000-8000-000000000404',
    'document_type','sale','document_id',v_sale->>'sale_id','reason','Anulación sintética sin devolución'));
  IF EXISTS(SELECT 1 FROM public.cash_movements WHERE session_id=(v_session->>'session_id')::uuid) THEN
    RAISE EXCEPTION 'annulment_invented_cash_refund';
  END IF;
  v_close:=public.close_cash_session(jsonb_build_object('idempotency_key','dca50000-0000-4000-8000-000000000405',
    'session_id',v_session->>'session_id','counts',jsonb_build_array(
      jsonb_build_object('method','efectivo','verified_amount','50.00'),
      jsonb_build_object('method','tarjeta','verified_amount','0.00'),
      jsonb_build_object('method','transferencia','verified_amount','0.00'),
      jsonb_build_object('method','otro','verified_amount','0.00'),
      jsonb_build_object('method','cheque','verified_amount','0.00'))));
  IF v_close->'annulments_by_method'->>'efectivo'<>'50.00'
    OR (SELECT (item->>'expected_amount')::numeric FROM jsonb_array_elements(v_close->'counts') item
      WHERE item->>'method'='efectivo')<>50.00 THEN
    RAISE EXCEPTION 'annulment_not_preserved_as_close_evidence';
  END IF;
  v_next := (public.open_cash_session(jsonb_build_object(
    'idempotency_key','dca50000-0000-4000-8000-000000000406','opening_amount','0.00'))->>'session_id')::uuid;
  IF public.get_cash_session_close_preview(v_next)->'annulments_by_method' IS DISTINCT FROM '{}'::jsonb THEN
    RAISE EXCEPTION 'first_shift_annulment_leaked_into_second_shift';
  END IF;
END
$checks$;
RESET ROLE;
ROLLBACK;
