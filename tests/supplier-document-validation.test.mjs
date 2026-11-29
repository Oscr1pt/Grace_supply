import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

test("supplier document trigger validates only Dominican numeric formats without bypassing RLS", () => {
  const migration = readFileSync(
    resolve(root, "supabase/migrations/20261128040543_validate_supplier_dominican_documents.sql"),
    "utf8",
  );
  const body = migration.match(/AS \$function\$([\s\S]*?)\$function\$/)?.[1] ?? "";

  assert.match(migration, /CREATE TRIGGER suppliers_validate_dominican_document/);
  assert.match(migration, /BEFORE INSERT OR UPDATE ON public\.suppliers/);
  assert.match(migration, /SET search_path = pg_catalog/i);
  assert.doesNotMatch(migration, /SECURITY DEFINER/i);
  assert.match(body, /NEW\.rnc IS NOT DISTINCT FROM OLD\.rnc/);
  assert.match(body, /NEW\.rnc ~ '\^\[0-9\[:space:\]-\]\+\$'/);
  assert.match(body, /length\(v_normalized\) IN \(9, 11\)/);
  assert.match(body, /supplier_dominican_document_invalid/);
  assert.match(
    migration,
    /REVOKE ALL ON FUNCTION private\.validate_supplier_dominican_document\(\) FROM PUBLIC, anon, authenticated/i,
  );
  assert.doesNotMatch(body, /INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE/i);
});

test("transactional SQL fixtures cover valid and rejected supplier document values", () => {
  const sql = readFileSync(
    resolve(root, "supabase/tests/supplier_document_validation.sql"),
    "utf8",
  );
  assert.match(sql, /1-01-12345-1/);
  assert.match(sql, /001-1234567-3/);
  assert.match(sql, /1-01-12345-2/);
  assert.match(sql, /001-1234567-4/);
  assert.match(sql, /Passport ABC-123/);
  assert.match(sql, /12345678/);
  assert.match(sql, /ROLLBACK;/);
});

test("supplier form presents the document error accessibly and stops before persistence", () => {
  const source = readFileSync(resolve(root, "src/routes/_app/suppliers.tsx"), "utf8");
  assert.match(source, /const errors = validatePartyForm\(form\)/);
  assert.match(
    source,
    /if \(Object\.keys\(errors\)\.length > 0\)\s*\{\s*setSaveState\("rejected"\);\s*return;/,
  );
  assert.match(source, /error=\{formErrors\.rnc\}/);
  assert.match(source, /aria-invalid=\{Boolean\(formErrors\.rnc\)\}/);
  assert.match(source, /aria-describedby=\{formErrors\.rnc \? "supplier-rnc-error" : undefined\}/);
});
