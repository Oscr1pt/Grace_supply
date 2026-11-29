import { readFileSync } from "node:fs";

// Emits read-only SQL. Keep the approved UUID manifest outside Git.
const tables = [
  "payment_reversals",
  "financial_compensations",
  "financial_audit_events",
  "inventory_tax_classification_audit",
  "credit_payments",
  "client_credits",
  "supplier_credits",
  "sale_lines",
  "purchase_lines",
  "sales",
  "purchases",
  "expenses",
  "business_operations",
  "inventory",
  "clients",
  "suppliers",
];
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const manifest = JSON.parse(readFileSync(process.argv[2] === "-" ? 0 : process.argv[2], "utf8"));
if (manifest.projectRef !== "qazjfofpfcwopcefupjl") throw new Error("Unexpected project");
if (!manifest.tables || Object.keys(manifest.tables).some((table) => !tables.includes(table))) {
  throw new Error("Unexpected table");
}

const queries = tables.map((table) => {
  const ids = manifest.tables[table] ?? [];
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string" || !uuid.test(id))) {
    throw new Error(`Invalid UUID list for ${table}`);
  }
  if (ids.length !== new Set(ids).size) throw new Error(`Duplicate UUID in ${table}`);
  const array = ids.map((id) => `'${id}'`).join(", ");
  return `SELECT '${table}' AS table_name, count(*) AS total, ${ids.length} AS approved,
  count(*) FILTER (WHERE id = ANY (ARRAY[${array}]::uuid[])) AS would_delete
FROM public.${table}`;
});
console.log("BEGIN READ ONLY;\n" + queries.join("\nUNION ALL\n") + ";\nROLLBACK;");
