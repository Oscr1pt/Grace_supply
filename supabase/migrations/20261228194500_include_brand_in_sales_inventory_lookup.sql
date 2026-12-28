CREATE OR REPLACE VIEW public.sales_inventory_lookup WITH (security_barrier = true) AS
  SELECT id, sku, name, price, quantity, tax_classification, brand
  FROM public.inventory
  WHERE (private.has_permission('sales') OR private.has_permission('purchases'))
    AND is_active;
