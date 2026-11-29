BEGIN;

CREATE OR REPLACE FUNCTION private.validate_supplier_dominican_document()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
DECLARE
  v_normalized text;
  v_total integer := 0;
  v_remainder integer;
  v_expected integer;
  v_weights integer[] := ARRAY[7, 9, 8, 6, 5, 4, 3, 2];
  v_index integer;
  v_product integer;
BEGIN
  -- Preserve historical documents when an unrelated supplier field changes.
  IF TG_OP = 'UPDATE' AND NEW.rnc IS NOT DISTINCT FROM OLD.rnc THEN
    RETURN NEW;
  END IF;

  IF NEW.rnc IS NULL OR btrim(NEW.rnc) = '' THEN
    RETURN NEW;
  END IF;

  -- Supplier documents may be non-Dominican or alphanumeric. Validate numeric
  -- values only when their normalized length identifies a Dominican RNC/cédula.
  IF NEW.rnc ~ '^[0-9[:space:]-]+$' THEN
    v_normalized := regexp_replace(btrim(NEW.rnc), '[^0-9]', '', 'g');
    IF length(v_normalized) IN (9, 11) THEN
      IF v_normalized ~ '^(.)\1+$' THEN
        RAISE EXCEPTION 'supplier_dominican_document_invalid' USING ERRCODE = '23514';
      END IF;

      IF length(v_normalized) = 11 THEN
        FOR v_index IN 1..10 LOOP
          v_product := substring(v_normalized, v_index, 1)::integer
            * CASE WHEN v_index % 2 = 1 THEN 1 ELSE 2 END;
          v_total := v_total + CASE WHEN v_product > 9 THEN v_product - 9 ELSE v_product END;
        END LOOP;
        v_expected := (10 - (v_total % 10)) % 10;
      ELSE
        FOR v_index IN 1..8 LOOP
          v_total := v_total + substring(v_normalized, v_index, 1)::integer * v_weights[v_index];
        END LOOP;
        v_remainder := v_total % 11;
        v_expected := CASE WHEN v_remainder IN (0, 1) THEN 0 ELSE 11 - v_remainder END;
      END IF;

      IF v_expected <> substring(v_normalized, length(v_normalized), 1)::integer THEN
        RAISE EXCEPTION 'supplier_dominican_document_invalid' USING ERRCODE = '23514';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION private.validate_supplier_dominican_document() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER suppliers_validate_dominican_document
  BEFORE INSERT OR UPDATE ON public.suppliers
  FOR EACH ROW
  EXECUTE FUNCTION private.validate_supplier_dominican_document();

COMMENT ON FUNCTION private.validate_supplier_dominican_document() IS
  'Validate Dominican RNC/cédula checksum on supplier document changes while retaining generic identifiers.';

COMMIT;
