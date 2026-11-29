-- Synthetic, transactional validation of supplier Dominican document checksums.
-- Run only against isolated local PostgreSQL; all rows are rolled back.
BEGIN;

DO $supplier_document_validation$
DECLARE
  v_supplier_id uuid := gen_random_uuid();
  v_invalid_document text;
BEGIN
  INSERT INTO public.suppliers(id, name, rnc)
  VALUES
    (v_supplier_id, 'Synthetic supplier blank document', ''),
    (gen_random_uuid(), 'Synthetic supplier valid RNC', '1-01-12345-1'),
    (gen_random_uuid(), 'Synthetic supplier valid cedula', '001-1234567-3'),
    (gen_random_uuid(), 'Synthetic supplier generic identifier', 'Passport ABC-123'),
    (gen_random_uuid(), 'Synthetic supplier foreign numeric identifier', '12345678');

  FOREACH v_invalid_document IN ARRAY ARRAY['1-01-12345-2', '001-1234567-4'] LOOP
    BEGIN
      INSERT INTO public.suppliers(name, rnc)
      VALUES ('Synthetic invalid supplier document', v_invalid_document);
      RAISE EXCEPTION 'invalid Dominican document unexpectedly inserted: %', v_invalid_document;
    EXCEPTION WHEN check_violation THEN
      IF SQLERRM <> 'supplier_dominican_document_invalid' THEN
        RAISE;
      END IF;
    END;
  END LOOP;

  BEGIN
    UPDATE public.suppliers SET rnc = '001-1234567-4' WHERE id = v_supplier_id;
    RAISE EXCEPTION 'invalid Dominican document unexpectedly updated';
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM <> 'supplier_dominican_document_invalid' THEN
      RAISE;
    END IF;
  END;

  UPDATE public.suppliers SET name = 'Synthetic supplier harmless edit' WHERE id = v_supplier_id;
END
$supplier_document_validation$;

ROLLBACK;
