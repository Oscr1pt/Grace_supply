import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const migration = readFileSync(
  new URL(
    "../supabase/migrations/20261223130000_allow_admin_update_cash_control_flag.sql",
    import.meta.url,
  ),
  "utf8",
);
const authMigration = readFileSync(
  new URL(
    "../supabase/migrations/20261022191000_chg05_database_authorization.sql",
    import.meta.url,
  ),
  "utf8",
);
const sqlTest = readFileSync(
  new URL("../supabase/tests/daily_cash_settings_authorization.sql", import.meta.url),
  "utf8",
);

test("cash flag grant is column-only and leaves active-admin RLS in place", () => {
  assert.match(
    migration,
    /GRANT UPDATE \(cash_control_enabled\) ON public\.settings TO authenticated/i,
  );
  assert.doesNotMatch(migration, /GRANT UPDATE ON public\.settings\s+TO authenticated/i);
  assert.doesNotMatch(
    migration,
    /DROP POLICY|ALTER TABLE.*DISABLE ROW LEVEL SECURITY|SECURITY DEFINER/i,
  );
  assert.match(
    authMigration,
    /CREATE POLICY settings_update ON public\.settings FOR UPDATE TO authenticated\s+USING \(private\.is_active_admin\(\)\) WITH CHECK \(private\.is_active_admin\(\)\)/i,
  );
  assert.match(
    sqlTest,
    /has_column_privilege\('authenticated', 'public\.settings', 'cash_control_enabled', 'UPDATE'\)/i,
  );
  assert.match(sqlTest, /employee_updated_cash_flag/);
  assert.match(sqlTest, /anonymous_updated_cash_flag/);
  assert.match(sqlTest, /ROLLBACK;/);
});
