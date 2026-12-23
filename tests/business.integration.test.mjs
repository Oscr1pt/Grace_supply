import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";
import { createServer } from "node:http";
import { execFileSync, spawn } from "node:child_process";

const enabled = process.env.RUN_LOCAL_BUSINESS_INTEGRATION === "1";
const url = process.env.LOCAL_SUPABASE_URL;
const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const databaseContainer = process.env.LOCAL_SUPABASE_CONTAINER;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 12);
const password = `Local-${crypto.randomUUID()}-9a!`;
const service =
  enabled && url && serviceKey
    ? createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
    : null;
let admin;
let employee;
let noSalesEmployee;
let clientId;
let supplierId;
let itemId;
let failItemId;
let failAdjustItemId;
let testSettings;
const extraSalesItems = [];
const extraClients = [];
const extraLegacySales = [];

const integration = test.describe("local atomic financial operations", { skip: !enabled }, () => {
  before(async () => {
    assert.ok(url && anonKey && serviceKey, "local Supabase URL and keys are required");
    assert.match(
      databaseContainer ?? "",
      /^supabase_db_[a-z0-9-]+$/,
      "an explicit local PostgreSQL container is required",
    );
    assert.ok(
      ["localhost", "127.0.0.1", "::1"].includes(new URL(url).hostname),
      "business integration tests only run against local Supabase",
    );

    for (const identity of [
      {
        key: "admin",
        role: "admin",
        permissions: [
          "dashboard",
          "clients",
          "suppliers",
          "inventory",
          "sales",
          "purchases",
          "expenses",
          "settings",
        ],
      },
      { key: "sales", role: "employee", permissions: ["sales"] },
      { key: "no-sales", role: "employee", permissions: ["dashboard"] },
    ]) {
      const email = `chg07-${identity.key}-${suffix}@example.test`;
      const created = await service.auth.admin.createUser({ email, password, email_confirm: true });
      assert.ifError(created.error);
      const profile = await service.from("user_profiles").insert({
        auth_user_id: created.data.user.id,
        username: `chg07-${identity.key}-${suffix}`,
        name: `Synthetic CHG-07 ${identity.key}`,
        role: identity.role,
        permissions: identity.permissions,
        active: true,
      });
      assert.ifError(profile.error);
      if (identity.key === "admin") admin = { id: created.data.user.id, email };
      else if (identity.key === "sales") employee = { id: created.data.user.id, email };
      else noSalesEmployee = { id: created.data.user.id, email };
    }

    const client = await service
      .from("clients")
      .insert({ name: `CHG07 client ${suffix}` })
      .select("id")
      .single();
    assert.ifError(client.error);
    clientId = client.data.id;
    const supplier = await service
      .from("suppliers")
      .insert({ name: `CHG07 supplier ${suffix}` })
      .select("id")
      .single();
    assert.ifError(supplier.error);
    supplierId = supplier.data.id;
    const item = await service
      .from("inventory")
      .insert({
        sku: `CHG07-${suffix}`,
        kind: "joya",
        name: `CHG07 item ${suffix}`,
        category: "otro",
        cost_price: 12.25,
        price: 100,
        quantity: 0,
      })
      .select("id")
      .single();
    assert.ifError(item.error);
    itemId = item.data.id;
    const failItem = await service
      .from("inventory")
      .insert({
        sku: `CHG07-FAILSALE-${suffix}`,
        kind: "joya",
        name: `CHG07 rollback fixture ${suffix}`,
        category: "otro",
        cost_price: 1,
        price: 10,
        quantity: 0,
      })
      .select("id")
      .single();
    assert.ifError(failItem.error);
    failItemId = failItem.data.id;
    const failAdjustItem = await service
      .from("inventory")
      .insert({
        sku: `CHG07-FAILADJUST-${suffix}`,
        kind: "joya",
        name: `CHG07 adjustment rollback fixture ${suffix}`,
        category: "otro",
        cost_price: 1,
        price: 10,
        quantity: 0,
      })
      .select("id")
      .single();
    assert.ifError(failAdjustItem.error);
    failAdjustItemId = failAdjustItem.data.id;

    const settings = await service.from("settings").select("*").single();
    assert.ifError(settings.error);
    testSettings = settings.data;
    // Synthetic local-only zero-tax fixture. This is not a business or tax policy approval.
    const policy = await service
      .from("settings")
      .update({
        // CHG-25-compatible synthetic mode: approved policy, but calculation disabled.
        tax_rate: 18,
        tax_policy_approved: true,
        tax_calculation_enabled: false,
        tax_policy_status: "approved",
        tax_policy_version: "chg25-test-fixture",
        tax_policy_approved_at: new Date().toISOString(),
        tax_policy_approved_by: admin.id,
        tax_receipt_mode: "internal",
        tax_prices_include: false,
        tax_rounding_policy: "line_half_up",
      })
      .eq("id", settings.data.id);
    assert.ifError(policy.error);

    // These triggers are scoped to the synthetic CHG-07 rollback fixtures below.
    directPostgres(`
      DROP TRIGGER IF EXISTS chg18_test_fail_supplier_credit ON public.supplier_credits;
      DROP TRIGGER IF EXISTS chg18_test_fail_sale_line ON public.sale_lines;
      DROP TRIGGER IF EXISTS chg18_test_fail_credit_update ON public.client_credits;
      DROP TRIGGER IF EXISTS chg18_test_fail_inventory_adjustment ON public.inventory;
      DROP FUNCTION IF EXISTS public.chg18_test_injected_business_failure();
      CREATE FUNCTION public.chg18_test_injected_business_failure() RETURNS trigger
      LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_TABLE_NAME = 'supplier_credits' AND to_jsonb(NEW)->>'invoice_no' LIKE 'CHG07-FAIL-%' THEN
          RAISE EXCEPTION 'synthetic supplier-credit failure' USING ERRCODE = '23514';
        ELSIF TG_TABLE_NAME = 'sale_lines' AND to_jsonb(NEW)->>'name' LIKE 'CHG07 rollback fixture %' THEN
          RAISE EXCEPTION 'synthetic sale-line failure' USING ERRCODE = '23514';
        ELSIF TG_TABLE_NAME = 'client_credits' AND TG_OP = 'UPDATE' AND to_jsonb(NEW)->>'due_date' = '1999-01-01' THEN
          RAISE EXCEPTION 'synthetic client-credit update failure' USING ERRCODE = '23514';
        ELSIF TG_TABLE_NAME = 'inventory'
          AND current_setting('grace.business_operation', true) = 'adjust_inventory'
          AND to_jsonb(NEW)->>'sku' LIKE 'CHG07-FAILADJUST-%' THEN
          RAISE EXCEPTION 'synthetic inventory failure' USING ERRCODE = '23514';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER chg18_test_fail_supplier_credit BEFORE INSERT ON public.supplier_credits
        FOR EACH ROW EXECUTE FUNCTION public.chg18_test_injected_business_failure();
      CREATE TRIGGER chg18_test_fail_sale_line BEFORE INSERT ON public.sale_lines
        FOR EACH ROW EXECUTE FUNCTION public.chg18_test_injected_business_failure();
      CREATE TRIGGER chg18_test_fail_credit_update BEFORE UPDATE ON public.client_credits
        FOR EACH ROW EXECUTE FUNCTION public.chg18_test_injected_business_failure();
      CREATE TRIGGER chg18_test_fail_inventory_adjustment BEFORE UPDATE ON public.inventory
        FOR EACH ROW EXECUTE FUNCTION public.chg18_test_injected_business_failure();
    `);
  });

  after(async () => {
    if (!service) return;
    directPostgres(`
      DROP TRIGGER IF EXISTS chg18_test_fail_supplier_credit ON public.supplier_credits;
      DROP TRIGGER IF EXISTS chg18_test_fail_sale_line ON public.sale_lines;
      DROP TRIGGER IF EXISTS chg18_test_fail_credit_update ON public.client_credits;
      DROP TRIGGER IF EXISTS chg18_test_fail_inventory_adjustment ON public.inventory;
      DROP FUNCTION IF EXISTS public.chg18_test_injected_business_failure();
    `);
    if (admin?.id || employee?.id) {
      const actorIds = [admin?.id, employee?.id].filter(Boolean);
      const operations = await service
        .from("business_operations")
        .select("id")
        .in("actor_id", actorIds);
      for (const operation of operations.data ?? []) {
        await service.from("payment_reversals").delete().eq("operation_id", operation.id);
        await service.from("financial_compensations").delete().eq("operation_id", operation.id);
        await service.from("financial_audit_events").delete().eq("operation_id", operation.id);
      }
      await service.from("business_operations").delete().in("actor_id", actorIds);
    }
    if (supplierId) {
      const purchases = await service.from("purchases").select("id").eq("supplier_id", supplierId);
      for (const purchase of purchases.data ?? []) {
        const credits = await service
          .from("supplier_credits")
          .select("id")
          .eq("purchase_id", purchase.id);
        for (const credit of credits.data ?? []) {
          await service.from("credit_payments").delete().eq("supplier_credit_id", credit.id);
          await service.from("supplier_credits").delete().eq("id", credit.id);
        }
        await service.from("purchase_lines").delete().eq("purchase_id", purchase.id);
        await service.from("purchases").delete().eq("id", purchase.id);
      }
    }
    for (const id of [itemId, failItemId, failAdjustItemId, ...extraSalesItems]) {
      if (id) {
        const sales = await service.from("sale_lines").select("sale_id").eq("item_id", id);
        const saleIds = [...new Set((sales.data ?? []).map((row) => row.sale_id))];
        for (const saleId of saleIds) {
          const credits = await service.from("client_credits").select("id").eq("sale_id", saleId);
          for (const credit of credits.data ?? []) {
            await service.from("credit_payments").delete().eq("client_credit_id", credit.id);
            await service.from("client_credits").delete().eq("id", credit.id);
          }
          await service.from("sale_payment_allocations").delete().eq("sale_id", saleId);
          await service.from("sale_lines").delete().eq("sale_id", saleId);
          await service.from("sales").delete().eq("id", saleId);
        }
        await service.from("inventory").delete().eq("id", id);
      }
    }
    for (const saleId of extraLegacySales) {
      await service.from("sale_payment_allocations").delete().eq("sale_id", saleId);
      await service.from("sale_lines").delete().eq("sale_id", saleId);
      await service.from("sales").delete().eq("id", saleId);
    }
    if (extraClients.length) await service.from("clients").delete().in("id", extraClients);
    if (clientId) await service.from("clients").delete().eq("id", clientId);
    if (supplierId) await service.from("suppliers").delete().eq("id", supplierId);
    if (testSettings) {
      await service
        .from("settings")
        .update({
          tax_rate: testSettings.tax_rate,
          tax_policy_approved: testSettings.tax_policy_approved,
          tax_calculation_enabled: testSettings.tax_calculation_enabled,
          tax_policy_status: testSettings.tax_policy_status,
          tax_policy_version: testSettings.tax_policy_version,
          tax_receipt_mode: testSettings.tax_receipt_mode,
          tax_prices_include: testSettings.tax_prices_include,
          tax_rounding_policy: testSettings.tax_rounding_policy,
        })
        .eq("id", testSettings.id);
    }
    for (const identity of [employee, noSalesEmployee, admin]) {
      if (!identity) continue;
      await service.from("user_profiles").delete().eq("auth_user_id", identity.id);
      await service.auth.admin.deleteUser(identity.id);
    }
  });

  async function signedIn(identity) {
    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const result = await client.auth.signInWithPassword({ email: identity.email, password });
    assert.ifError(result.error);
    return client;
  }

  function directPostgresJson(sql) {
    const output = execFileSync(
      "docker",
      [
        "exec",
        "-i",
        databaseContainer,
        "psql",
        "-X",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "postgres",
      ],
      {
        input: `${sql}\n`,
        encoding: "utf8",
        windowsHide: true,
      },
    );
    return JSON.parse(output.trim());
  }

  function directPostgres(sql) {
    return execFileSync(
      "docker",
      [
        "exec",
        "-i",
        databaseContainer,
        "psql",
        "-X",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "postgres",
      ],
      {
        input: `${sql}\n`,
        encoding: "utf8",
        windowsHide: true,
      },
    );
  }

  async function lockInventoryRow(item) {
    const client = spawn(
      "docker",
      [
        "exec",
        "-i",
        databaseContainer,
        "psql",
        "-X",
        "-A",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        "-U",
        "postgres",
        "-d",
        "postgres",
      ],
      {
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      },
    );
    let output = "";
    let errorOutput = "";
    client.stdout.on("data", (chunk) => {
      output += chunk.toString("utf8");
    });
    client.stderr.on("data", (chunk) => {
      errorOutput += chunk.toString("utf8");
    });
    client.stdin.write(
      `BEGIN; SELECT id FROM public.inventory WHERE id=${sqlString(item)}::uuid FOR UPDATE; SELECT 'LOCK_READY';\n`,
    );
    const deadline = Date.now() + 5000;
    while (!output.includes("LOCK_READY") && Date.now() < deadline) {
      if (client.exitCode !== null)
        throw new Error(`Inventory row lock helper exited: ${errorOutput}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    if (!output.includes("LOCK_READY")) {
      client.kill();
      throw new Error("Could not acquire the CHG-07 fixture inventory row lock");
    }
    return client;
  }

  async function waitForPostPurchaseLock() {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const pid = directPostgres(`
        SELECT pid FROM pg_stat_activity
        WHERE pid <> pg_backend_pid() AND state = 'active'
          AND wait_event_type = 'Lock' AND query ILIKE '%post_purchase%'
        ORDER BY query_start DESC LIMIT 1;
      `).trim();
      if (pid) return pid;
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    throw new Error("post_purchase did not reach the held inventory row lock");
  }

  async function releaseInventoryRowLock(client) {
    await new Promise((resolve, reject) => {
      client.once("error", reject);
      client.once("exit", (code) =>
        code === 0 ? resolve() : reject(new Error(`Inventory lock helper exited with ${code}`)),
      );
      client.stdin.end("ROLLBACK;\n\\q\n");
    });
  }

  const sqlString = (value) => `'${String(value).replaceAll("'", "''")}'`;

  test("authorized purchase, restock and supplier credit are one durable idempotent operation", async () => {
    const actor = await signedIn(admin);
    const request = {
      idempotency_key: crypto.randomUUID(),
      supplier_id: supplierId,
      item_id: itemId,
      description: `Synthetic bulk purchase ${suffix}`,
      quantity: 3,
      unit_cost: "12.25",
      restock: true,
      payment_type: "credito",
      invoice_no: `CHG07-${suffix}`,
      due_date: "2026-12-31",
    };

    const first = await actor.rpc("post_purchase", { p_request: request });
    assert.ifError(first.error);
    assert.ok(first.data.purchase_id);
    assert.ok(first.data.supplier_credit_id);
    assert.equal(first.data.total, "36.75");

    const replay = await actor.rpc("post_purchase", { p_request: request });
    assert.ifError(replay.error);
    assert.deepEqual(replay.data, first.data, "a lost response retry returns the original result");

    const purchaseRows = await service
      .from("purchases")
      .select("id,total")
      .eq("invoice_no", request.invoice_no);
    assert.ifError(purchaseRows.error);
    assert.equal(purchaseRows.data.length, 1);
    const stock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(stock.error);
    assert.equal(stock.data.quantity, 3);
    const credit = await service
      .from("supplier_credits")
      .select("total,paid,balance")
      .eq("id", first.data.supplier_credit_id)
      .single();
    assert.ifError(credit.error);
    assert.deepEqual(credit.data, { total: 36.75, paid: 0, balance: 36.75 });

    const supplierPaymentRequest = {
      idempotency_key: crypto.randomUUID(),
      credit_type: "supplier",
      credit_id: first.data.supplier_credit_id,
      amount: "10.00",
      method: "transferencia",
    };
    const supplierPayment = await actor.rpc("post_credit_payment", {
      p_request: supplierPaymentRequest,
    });
    assert.ifError(supplierPayment.error);
    const supplierPaymentReplay = await actor.rpc("post_credit_payment", {
      p_request: supplierPaymentRequest,
    });
    assert.ifError(supplierPaymentReplay.error);
    assert.deepEqual(supplierPaymentReplay.data, supplierPayment.data);
    const updatedSupplierCredit = await service
      .from("supplier_credits")
      .select("paid,balance")
      .eq("id", first.data.supplier_credit_id)
      .single();
    assert.deepEqual(updatedSupplierCredit.data, { paid: 10, balance: 26.75 });

    const changedPayload = await actor.rpc("post_purchase", {
      p_request: { ...request, quantity: 4 },
    });
    assert.ok(
      changedPayload.error,
      "reusing an idempotency key with changed content is a conflict",
    );
    const afterConflict = await service
      .from("purchases")
      .select("id")
      .eq("invoice_no", request.invoice_no);
    assert.equal(afterConflict.data.length, 1);
  });

  test("purchase is denied without its current permission", async () => {
    const actor = await signedIn(employee);
    const denied = await actor.rpc("post_purchase", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        quantity: 1,
        unit_cost: "1.00",
        payment_type: "contado",
        description: `Denied ${suffix}`,
      },
    });
    assert.equal(denied.error?.code, "42501");
    const rows = await service
      .from("purchases")
      .select("id")
      .ilike("description", `Denied ${suffix}`);
    assert.ifError(rows.error);
    assert.equal(rows.data.length, 0);
  });

  test("a forced supplier-credit write failure rolls back the purchase and stock increment", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(before.error);
    const invoice = `CHG07-FAIL-${suffix}`;
    const failed = await actor.rpc("post_purchase", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        supplier_id: supplierId,
        item_id: itemId,
        description: `Injected rollback ${suffix}`,
        quantity: 2,
        unit_cost: "3.25",
        restock: true,
        payment_type: "credito",
        invoice_no: invoice,
      },
    });
    assert.equal(failed.error?.code, "23514");
    const purchases = await service.from("purchases").select("id").eq("invoice_no", invoice);
    assert.ifError(purchases.error);
    assert.equal(purchases.data.length, 0);
    const after = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(after.data.quantity, before.data.quantity);
    const credits = await service.from("supplier_credits").select("id").eq("invoice_no", invoice);
    assert.equal(credits.data.length, 0);
  });

  test("a forced sale-line failure rolls back the sale header", async () => {
    const actor = await signedIn(admin);
    const seeded = await service.from("inventory").update({ quantity: 1 }).eq("id", failItemId);
    assert.ifError(seeded.error);
    const before = await service.from("sales").select("id").eq("client_id", clientId);
    assert.ifError(before.error);
    const failed = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: failItemId, quantity: 1, expected_unit_price: "10.00" }],
      },
    });
    assert.equal(failed.error?.code, "23514");
    const after = await service.from("sales").select("id").eq("client_id", clientId);
    assert.equal(after.data.length, before.data.length);
    const stock = await service.from("inventory").select("quantity").eq("id", failItemId).single();
    assert.equal(stock.data.quantity, 1);
  });

  test("a forced credit-balance failure rolls back the preceding payment insert", async () => {
    const actor = await signedIn(admin);
    const seeded = await service.from("inventory").update({ quantity: 1 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const sale = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "credito",
        due_date: "1999-01-01",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(sale.error);
    const before = await service
      .from("credit_payments")
      .select("id")
      .eq("client_credit_id", sale.data.client_credit_id);
    assert.equal(before.data.length, 0);
    const paymentKey = crypto.randomUUID();
    const failed = await actor.rpc("post_credit_payment", {
      p_request: {
        idempotency_key: paymentKey,
        credit_type: "client",
        credit_id: sale.data.client_credit_id,
        amount: "25.00",
        method: "efectivo",
      },
    });
    assert.equal(failed.error?.code, "23514");
    const after = await service
      .from("credit_payments")
      .select("id")
      .eq("client_credit_id", sale.data.client_credit_id);
    assert.equal(after.data.length, 0);
    const credit = await service
      .from("client_credits")
      .select("paid,balance")
      .eq("id", sale.data.client_credit_id)
      .single();
    assert.deepEqual(credit.data, { paid: 0, balance: 100 });
    const operation = await service
      .from("business_operations")
      .select("id")
      .eq("actor_id", admin.id)
      .eq("idempotency_key", paymentKey);
    assert.equal(operation.data.length, 0);
  });

  test("sale posts current catalog price, stock, and customer credit atomically; payment replays safely", async () => {
    const actor = await signedIn(employee);
    const seeded = await service.from("inventory").update({ quantity: 3 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const saleRequest = {
      idempotency_key: crypto.randomUUID(),
      client_id: clientId,
      actor_id: crypto.randomUUID(),
      payment_type: "credito",
      due_date: "2026-12-31",
      total: "0.01",
      lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
    };
    const missingQuote = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: itemId, quantity: 1 }],
      },
    });
    assert.equal(missingQuote.error?.code, "22023");
    const sale = await actor.rpc("post_sale", { p_request: saleRequest });
    assert.ifError(sale.error);
    assert.equal(sale.data.total, "100.00");
    assert.ok(sale.data.client_credit_id);
    assert.deepEqual(sale.data.payment_allocations, [{ method: "credito", amount: "100.00" }]);
    const saleReplay = await actor.rpc("post_sale", { p_request: saleRequest });
    assert.ifError(saleReplay.error);
    assert.deepEqual(saleReplay.data, sale.data);
    const revoke = await service
      .from("user_profiles")
      .update({ active: false })
      .eq("auth_user_id", employee.id);
    assert.ifError(revoke.error);
    const revokedReplay = await actor.rpc("post_sale", { p_request: saleRequest });
    assert.equal(
      revokedReplay.error?.code,
      "42501",
      "revocation is checked before returning an old result",
    );
    const restore = await service
      .from("user_profiles")
      .update({ active: true })
      .eq("auth_user_id", employee.id);
    assert.ifError(restore.error);
    const changedPrice = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "99.00" }],
      },
    });
    assert.equal(changedPrice.error?.code, "PT409");
    const stockAfterSale = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.equal(stockAfterSale.data.quantity, 2);

    const paymentRequest = {
      idempotency_key: crypto.randomUUID(),
      credit_type: "client",
      credit_id: sale.data.client_credit_id,
      amount: "40.00",
      method: "efectivo",
    };
    const forbiddenPayment = await actor.rpc("post_credit_payment", { p_request: paymentRequest });
    assert.equal(
      forbiddenPayment.error?.code,
      "42501",
      "sales permission does not grant client-payment permission",
    );
    const clientActor = await signedIn(admin);
    const payment = await clientActor.rpc("post_credit_payment", { p_request: paymentRequest });
    assert.ifError(payment.error);
    const replay = await clientActor.rpc("post_credit_payment", { p_request: paymentRequest });
    assert.ifError(replay.error);
    assert.deepEqual(replay.data, payment.data);
    const credit = await service
      .from("client_credits")
      .select("total,paid,balance,status")
      .eq("id", sale.data.client_credit_id)
      .single();
    assert.deepEqual(credit.data, { total: 100, paid: 40, balance: 60, status: "parcial" });
    const paymentRows = await service
      .from("credit_payments")
      .select("id")
      .eq("client_credit_id", sale.data.client_credit_id);
    assert.equal(paymentRows.data.length, 1);
    const overpay = await clientActor.rpc("post_credit_payment", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        credit_type: "client",
        credit_id: sale.data.client_credit_id,
        amount: "60.01",
        method: "efectivo",
      },
    });
    assert.equal(overpay.error?.code, "23514");
    const unchanged = await service
      .from("client_credits")
      .select("paid,balance")
      .eq("id", sale.data.client_credit_id)
      .single();
    assert.deepEqual(unchanged.data, { paid: 40, balance: 60 });
  });

  test("concurrent sales cannot consume more than the last available unit", async () => {
    const actor = await signedIn(admin);
    const seeded = await service.from("inventory").update({ quantity: 1 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const attempts = await Promise.all(
      [1, 2].map(() =>
        actor.rpc("post_sale", {
          p_request: {
            idempotency_key: crypto.randomUUID(),
            client_id: clientId,
            payment_type: "contado",
            lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
          },
        }),
      ),
    );
    assert.equal(attempts.filter((result) => !result.error).length, 1);
    assert.equal(attempts.filter((result) => result.error).length, 1);
    const stock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(stock.data.quantity, 0);
  });

  test("concurrent independent sessions cannot overpay one customer debt", async () => {
    const seller = await signedIn(employee);
    const payerA = await signedIn(admin);
    const payerB = await signedIn(admin);
    const seeded = await service.from("inventory").update({ quantity: 1 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const sale = await seller.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "credito",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(sale.error);
    const requests = [70, 40].map((amount) => ({
      idempotency_key: crypto.randomUUID(),
      credit_type: "client",
      credit_id: sale.data.client_credit_id,
      amount: amount.toFixed(2),
      method: "efectivo",
    }));
    const attempts = await Promise.all([
      payerA.rpc("post_credit_payment", { p_request: requests[0] }),
      payerB.rpc("post_credit_payment", { p_request: requests[1] }),
    ]);
    assert.equal(attempts.filter((result) => !result.error).length, 1);
    assert.equal(attempts.filter((result) => result.error).length, 1);
    const credit = await service
      .from("client_credits")
      .select("total,paid,balance,status")
      .eq("id", sale.data.client_credit_id)
      .single();
    assert.ifError(credit.error);
    assert.equal(credit.data.total, 100);
    assert.ok([40, 70].includes(credit.data.paid));
    assert.equal(credit.data.balance, 100 - credit.data.paid);
    assert.equal(credit.data.status, "parcial");
    const payments = await service
      .from("credit_payments")
      .select("id,amount")
      .eq("client_credit_id", sale.data.client_credit_id);
    assert.ifError(payments.error);
    assert.equal(payments.data.length, 1);
    assert.equal(Number(payments.data[0].amount), credit.data.paid);
    const persisted =
      directPostgresJson(`SELECT jsonb_build_object('total',total,'paid',paid,'balance',balance,
      'payments',(SELECT count(*) FROM public.credit_payments WHERE client_credit_id=${sqlString(sale.data.client_credit_id)}::uuid))
      FROM public.client_credits WHERE id=${sqlString(sale.data.client_credit_id)}::uuid;`);
    assert.deepEqual(persisted, {
      total: 100,
      paid: credit.data.paid,
      balance: credit.data.balance,
      payments: 1,
    });
  });

  test("concurrent purchase and sale on one item preserve stock and both documents", async () => {
    const buyer = await signedIn(admin);
    const seller = await signedIn(employee);
    const seeded = await service.from("inventory").update({ quantity: 2 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const invoice = `CHG07-MIX-${suffix}`;
    const purchaseRequest = {
      idempotency_key: crypto.randomUUID(),
      supplier_id: supplierId,
      item_id: itemId,
      description: `Concurrent synthetic restock ${suffix}`,
      quantity: 2,
      unit_cost: "12.25",
      restock: true,
      payment_type: "contado",
      invoice_no: invoice,
    };
    const saleRequest = {
      idempotency_key: crypto.randomUUID(),
      client_id: clientId,
      payment_type: "contado",
      lines: [{ item_id: itemId, quantity: 2, expected_unit_price: "100.00" }],
    };
    const [purchase, sale] = await Promise.all([
      buyer.rpc("post_purchase", { p_request: purchaseRequest }),
      seller.rpc("post_sale", { p_request: saleRequest }),
    ]);
    assert.ifError(purchase.error);
    assert.ifError(sale.error);
    const stock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(stock.error);
    assert.equal(stock.data.quantity, 2);
    const purchaseDoc = await service
      .from("purchases")
      .select("id,quantity")
      .eq("invoice_no", invoice)
      .single();
    assert.ifError(purchaseDoc.error);
    assert.equal(purchaseDoc.data.quantity, 2);
    const purchaseOperation = await service
      .from("business_operations")
      .select("request,result")
      .eq("id", purchase.data.operation_id)
      .single();
    assert.ifError(purchaseOperation.error);
    assert.equal(purchaseOperation.data.request.restock, true);
    assert.equal(purchaseOperation.data.request.quantity, 2);
    assert.ok([2, 4].includes(Number(purchaseOperation.data.result.stock_quantity)));
    const saleLine = await service
      .from("sale_lines")
      .select("sale_id,quantity")
      .eq("sale_id", sale.data.sale_id)
      .single();
    assert.ifError(saleLine.error);
    assert.equal(saleLine.data.quantity, 2);
    const saleOperation = await service
      .from("business_operations")
      .select("request,result")
      .eq("id", sale.data.operation_id)
      .single();
    assert.ifError(saleOperation.error);
    assert.equal(saleOperation.data.request.lines[0].quantity, 2);
    assert.equal(saleOperation.data.result.sale_id, sale.data.sale_id);
    assert.ok([0, 2].includes(Number(saleOperation.data.result.stock[itemId])));
    const persisted = directPostgresJson(`SELECT jsonb_build_object(
      'quantity',(SELECT quantity FROM public.inventory WHERE id=${sqlString(itemId)}::uuid),
      'purchases',(SELECT count(*) FROM public.purchases WHERE invoice_no=${sqlString(invoice)}),
      'sale_lines',(SELECT count(*) FROM public.sale_lines WHERE sale_id=${sqlString(sale.data.sale_id)}::uuid),
      'purchase_restock',(SELECT request->>'restock' FROM public.business_operations WHERE id=${sqlString(purchase.data.operation_id)}::uuid))`);
    assert.deepEqual(persisted, {
      quantity: 2,
      purchases: 1,
      sale_lines: 1,
      purchase_restock: "true",
    });
  });

  test("simultaneous same-key requests across sessions return one durable result and reject changed content", async () => {
    const sessionA = await signedIn(admin);
    const sessionB = await signedIn(admin);
    const key = crypto.randomUUID();
    const invoice = `CHG07-IDEM-${suffix}`;
    const beforeStock = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.ifError(beforeStock.error);
    const request = {
      idempotency_key: key,
      supplier_id: supplierId,
      item_id: itemId,
      description: `Concurrent idempotent purchase ${suffix}`,
      quantity: 1,
      unit_cost: "12.25",
      restock: true,
      payment_type: "contado",
      invoice_no: invoice,
    };
    const [first, second] = await Promise.all([
      sessionA.rpc("post_purchase", { p_request: request }),
      sessionB.rpc("post_purchase", { p_request: request }),
    ]);
    assert.ifError(first.error);
    assert.ifError(second.error);
    assert.deepEqual(first.data, second.data);
    const docs = await service.from("purchases").select("id").eq("invoice_no", invoice);
    assert.ifError(docs.error);
    assert.equal(docs.data.length, 1);
    const operations = await service
      .from("business_operations")
      .select("id,result")
      .eq("actor_id", admin.id)
      .eq("operation_type", "purchase")
      .eq("idempotency_key", key);
    assert.ifError(operations.error);
    assert.equal(operations.data.length, 1);
    assert.deepEqual(operations.data[0].result, first.data);
    const changed = await sessionB.rpc("post_purchase", { p_request: { ...request, quantity: 3 } });
    assert.ok(changed.error);
    const stock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(stock.data.quantity, beforeStock.data.quantity + 1);
    const persisted = directPostgresJson(`SELECT jsonb_build_object(
      'quantity',(SELECT quantity FROM public.inventory WHERE id=${sqlString(itemId)}::uuid),
      'purchases',(SELECT count(*) FROM public.purchases WHERE invoice_no=${sqlString(invoice)}),
      'operations',(SELECT count(*) FROM public.business_operations WHERE actor_id=${sqlString(admin.id)}::uuid
        AND operation_type='purchase' AND idempotency_key=${sqlString(key)}::uuid))`);
    assert.deepEqual(persisted, {
      quantity: beforeStock.data.quantity + 1,
      purchases: 1,
      operations: 1,
    });
  });

  test("transport loss before and after commit is reconciled by UUID without partial writes", async () => {
    const actor = await signedIn(admin);
    const session = await actor.auth.getSession();
    assert.ifError(session.error);
    const beforeKey = crypto.randomUUID();
    const beforeInvoice = `CHG07-BEFORE-${suffix}`;
    const stockBeforeInterruption = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.ifError(stockBeforeInterruption.error);
    const beforeRequest = {
      idempotency_key: beforeKey,
      supplier_id: supplierId,
      item_id: itemId,
      description: `Pre-commit disconnect ${suffix}`,
      quantity: 3,
      unit_cost: "2.00",
      restock: true,
      payment_type: "contado",
      invoice_no: beforeInvoice,
    };
    const locker = await lockInventoryRow(itemId);
    const abort = new AbortController();
    const interrupted = fetch(`${url}/rest/v1/rpc/post_purchase`, {
      method: "POST",
      signal: abort.signal,
      headers: {
        apikey: anonKey,
        authorization: `Bearer ${session.data.session.access_token}`,
        "content-type": "application/json",
        "content-profile": "public",
        "accept-profile": "public",
      },
      body: JSON.stringify({ p_request: beforeRequest }),
    });
    try {
      await waitForPostPurchaseLock();
      abort.abort();
      await assert.rejects(interrupted, (error) => error.name === "AbortError");
    } finally {
      await releaseInventoryRowLock(locker);
    }
    await new Promise((resolve) => setTimeout(resolve, 4500));
    const beforeDoc = await service.from("purchases").select("id").eq("invoice_no", beforeInvoice);
    assert.ifError(beforeDoc.error);
    const beforeOperation = await service
      .from("business_operations")
      .select("id,result")
      .eq("actor_id", admin.id)
      .eq("operation_type", "purchase")
      .eq("idempotency_key", beforeKey);
    assert.ifError(beforeOperation.error);
    assert.ok(beforeDoc.data.length === 0 || beforeDoc.data.length === 1);
    if (beforeDoc.data.length === 0)
      assert.equal(
        beforeOperation.data.length,
        0,
        "pre-commit cancellation rolls back the reservation too",
      );
    else {
      assert.equal(beforeOperation.data.length, 1);
      const reconciliation = await actor.rpc("get_business_operation", {
        p_operation_type: "purchase",
        p_idempotency_key: beforeKey,
      });
      assert.ifError(reconciliation.error);
      assert.deepEqual(reconciliation.data, beforeOperation.data[0].result);
    }
    const retry = await actor.rpc("post_purchase", { p_request: beforeRequest });
    assert.ifError(retry.error);
    const afterBeforeRetry = await service
      .from("purchases")
      .select("id")
      .eq("invoice_no", beforeInvoice);
    assert.equal(afterBeforeRetry.data.length, 1);
    const stockAfterBeforeRetry = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.equal(stockAfterBeforeRetry.data.quantity, stockBeforeInterruption.data.quantity + 3);
    const beforePostgres = directPostgresJson(`SELECT jsonb_build_object(
      'quantity',(SELECT quantity FROM public.inventory WHERE id=${sqlString(itemId)}::uuid),
      'purchases',(SELECT count(*) FROM public.purchases WHERE invoice_no=${sqlString(beforeInvoice)}),
      'operations',(SELECT count(*) FROM public.business_operations WHERE actor_id=${sqlString(admin.id)}::uuid
        AND operation_type='purchase' AND idempotency_key=${sqlString(beforeKey)}::uuid))`);
    assert.deepEqual(beforePostgres, {
      quantity: stockBeforeInterruption.data.quantity + 3,
      purchases: 1,
      operations: 1,
    });

    const afterKey = crypto.randomUUID();
    const afterInvoice = `CHG07-AFTER-${suffix}`;
    const stockBeforeLostResponse = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.ifError(stockBeforeLostResponse.error);
    const afterRequest = {
      idempotency_key: afterKey,
      supplier_id: supplierId,
      item_id: itemId,
      description: `Post-commit lost response ${suffix}`,
      quantity: 2,
      unit_cost: "3.00",
      restock: true,
      payment_type: "contado",
      invoice_no: afterInvoice,
    };
    const proxy = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const upstream = await fetch(`${url}${req.url}`, {
        method: req.method,
        headers: {
          apikey: anonKey,
          authorization: `Bearer ${session.data.session.access_token}`,
          "content-type": "application/json",
          "content-profile": "public",
          "accept-profile": "public",
        },
        body: Buffer.concat(chunks),
      });
      await upstream.arrayBuffer();
      res.destroy(); // Lose the response after PostgREST has received PostgreSQL's committed RPC result.
    });
    await new Promise((resolve) => proxy.listen(0, "127.0.0.1", resolve));
    const address = proxy.address();
    try {
      await assert.rejects(
        fetch(`http://127.0.0.1:${address.port}/rest/v1/rpc/post_purchase`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ p_request: afterRequest }),
        }),
      );
    } finally {
      await new Promise((resolve) => proxy.close(resolve));
    }
    const committed = await service.from("purchases").select("id").eq("invoice_no", afterInvoice);
    assert.ifError(committed.error);
    assert.equal(committed.data.length, 1);
    const durable = await service
      .from("business_operations")
      .select("id,result")
      .eq("actor_id", admin.id)
      .eq("operation_type", "purchase")
      .eq("idempotency_key", afterKey);
    assert.ifError(durable.error);
    assert.equal(durable.data.length, 1);
    const reconciliation = await actor.rpc("get_business_operation", {
      p_operation_type: "purchase",
      p_idempotency_key: afterKey,
    });
    assert.ifError(reconciliation.error);
    assert.deepEqual(reconciliation.data, durable.data[0].result);
    const replay = await actor.rpc("post_purchase", { p_request: afterRequest });
    assert.ifError(replay.error);
    assert.deepEqual(replay.data, durable.data[0].result);
    const noDuplicate = await service.from("purchases").select("id").eq("invoice_no", afterInvoice);
    assert.equal(noDuplicate.data.length, 1);
    const stockAfterLostResponse = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.equal(stockAfterLostResponse.data.quantity, stockBeforeLostResponse.data.quantity + 2);
    const afterPostgres = directPostgresJson(`SELECT jsonb_build_object(
      'quantity',(SELECT quantity FROM public.inventory WHERE id=${sqlString(itemId)}::uuid),
      'purchases',(SELECT count(*) FROM public.purchases WHERE invoice_no=${sqlString(afterInvoice)}),
      'operations',(SELECT count(*) FROM public.business_operations WHERE actor_id=${sqlString(admin.id)}::uuid
        AND operation_type='purchase' AND idempotency_key=${sqlString(afterKey)}::uuid))`);
    assert.deepEqual(afterPostgres, {
      quantity: stockBeforeLostResponse.data.quantity + 2,
      purchases: 1,
      operations: 1,
    });
  });

  test("unapproved tax configuration blocks sale without a false financial result", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("sales").select("id").eq("client_id", clientId);
    assert.ifError(before.error);
    const configured = await service
      .from("settings")
      .update({ tax_policy_approved: false })
      .eq("id", testSettings.id);
    assert.ifError(configured.error);
    const result = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.equal(result.error?.code, "55000");
    const after = await service.from("sales").select("id").eq("client_id", clientId);
    assert.equal(after.data.length, before.data.length);
    const restore = await service
      .from("settings")
      .update({ tax_policy_approved: true })
      .eq("id", testSettings.id);
    assert.ifError(restore.error);
  });

  test("inventory adjustment checks permission, expected stock, and nonnegative quantity", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(before.error);
    const request = {
      idempotency_key: crypto.randomUUID(),
      item_id: itemId,
      delta: 2,
      expected_quantity: before.data.quantity,
      reason: "Synthetic CHG-07 local count",
    };
    const posted = await actor.rpc("adjust_inventory", { p_request: request });
    assert.ifError(posted.error);
    assert.equal(posted.data.quantity, before.data.quantity + 2);
    assert.equal(posted.data.reason, request.reason);
    const replay = await actor.rpc("adjust_inventory", { p_request: request });
    assert.ifError(replay.error);
    assert.deepEqual(replay.data, posted.data);
    const stale = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        expected_quantity: before.data.quantity,
        reason: "Stale synthetic count",
      },
    });
    assert.equal(stale.error?.code, "PT409");
    const employeeActor = await signedIn(employee);
    const denied = await employeeActor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        reason: "Denied count",
      },
    });
    assert.equal(denied.error?.code, "42501");
  });

  test("a forced inventory write failure leaves neither stock nor an idempotency result", async () => {
    const actor = await signedIn(admin);
    const seeded = await service
      .from("inventory")
      .update({ quantity: 1 })
      .eq("id", failAdjustItemId);
    assert.ifError(seeded.error);
    const key = crypto.randomUUID();
    const failed = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: key,
        item_id: failAdjustItemId,
        delta: 1,
        expected_quantity: 1,
        reason: "Injected local failure",
      },
    });
    assert.equal(failed.error?.code, "23514");
    const stock = await service
      .from("inventory")
      .select("quantity")
      .eq("id", failAdjustItemId)
      .single();
    assert.equal(stock.data.quantity, 1);
    const operation = await service
      .from("business_operations")
      .select("id")
      .eq("actor_id", admin.id)
      .eq("idempotency_key", key);
    assert.equal(operation.data.length, 0);
  });

  test("posted operations create an immutable audit event attributed to the Auth actor", async () => {
    const actor = await signedIn(admin);
    const auditBefore = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.ifError(auditBefore.error);
    const result = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        reason: "Synthetic CHG-08 audit fixture",
        actor_id: employee.id,
        occurred_at: "2000-01-01T00:00:00Z",
      },
    });
    assert.ifError(result.error);
    const event = await service
      .from("financial_audit_events")
      .select("id,operation_id,actor_id,event_type,entity_type,entity_id,occurred_at,details")
      .eq("operation_id", result.data.operation_id)
      .single();
    assert.ifError(event.error);
    assert.equal(event.data.actor_id, admin.id);
    assert.equal(event.data.event_type, "inventory_adjustment");
    assert.equal(event.data.entity_type, "inventory");
    assert.equal(event.data.entity_id, itemId);
    assert.equal(event.data.details.reason, "Synthetic CHG-08 audit fixture");
    assert.equal(String(event.data.details.delta), "1");
    assert.equal(String(event.data.details.previous_quantity), String(auditBefore.data.quantity));
    assert.equal(String(event.data.details.quantity), String(auditBefore.data.quantity + 1));
    assert.ok(Number.isFinite(Date.parse(event.data.occurred_at)));
    assert.ok(Date.parse(event.data.occurred_at) > Date.parse("2026-10-01T00:00:00Z"));
    assert.equal(JSON.stringify(event.data.details).match(/password|token|secret/i), null);
    const adminRead = await actor
      .from("financial_audit_events")
      .select("id")
      .eq("id", event.data.id);
    assert.ifError(adminRead.error);
    assert.equal(adminRead.data.length, 1);

    const employeeActor = await signedIn(employee);
    const hidden = await employeeActor
      .from("financial_audit_events")
      .select("id")
      .eq("id", event.data.id);
    assert.equal(hidden.error, null);
    assert.equal(hidden.data.length, 0);
    const changed = await employeeActor
      .from("financial_audit_events")
      .update({ event_type: "forged" })
      .eq("id", event.data.id);
    assert.ok(changed.error);
    const inserted = await employeeActor.from("financial_audit_events").insert({
      operation_id: event.data.operation_id,
      actor_id: employee.id,
      event_type: "forged",
      entity_type: "inventory",
      entity_id: itemId,
    });
    assert.ok(inserted.error);
    const deleted = await employeeActor
      .from("financial_audit_events")
      .delete()
      .eq("id", event.data.id);
    assert.ok(deleted.error);
    const stillThere = await service
      .from("financial_audit_events")
      .select("id,event_type")
      .eq("id", event.data.id)
      .single();
    assert.equal(stillThere.data.event_type, "inventory_adjustment");
  });

  test("administrator annulment is concurrent-idempotent, compensates stock, and preserves the original", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(before.error);
    const stocked = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        reason: "Synthetic annulment stock",
      },
    });
    assert.ifError(stocked.error);
    const posted = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(posted.error);
    const annulRequest = {
      idempotency_key: crypto.randomUUID(),
      document_type: "sale",
      document_id: posted.data.sale_id,
      reason: "Synthetic local correction",
    };
    const attempts = await Promise.all([
      actor.rpc("annul_financial_document", { p_request: annulRequest }),
      actor.rpc("annul_financial_document", { p_request: annulRequest }),
    ]);
    assert.ifError(attempts[0].error);
    assert.ifError(attempts[1].error);
    assert.deepEqual(attempts[0].data, attempts[1].data);
    const original = await service
      .from("sales")
      .select("id,total,voided_at,voided_by,void_reason")
      .eq("id", posted.data.sale_id)
      .single();
    assert.ifError(original.error);
    assert.equal(original.data.total, 100);
    assert.equal(original.data.voided_by, admin.id);
    assert.equal(original.data.void_reason, "Synthetic local correction");
    assert.ok(original.data.voided_at);
    const savedLine = await service
      .from("sale_lines")
      .select("unit_price,quantity")
      .eq("sale_id", posted.data.sale_id)
      .single();
    assert.ifError(savedLine.error);
    assert.deepEqual(savedLine.data, { unit_price: 100, quantity: 1 });
    const reportRows = await service
      .from("sales")
      .select("total,voided_at")
      .eq("id", posted.data.sale_id);
    assert.ifError(reportRows.error);
    assert.equal(
      reportRows.data.filter((row) => !row.voided_at).reduce((sum, row) => sum + row.total, 0),
      0,
    );
    const stock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(stock.data.quantity, before.data.quantity + 1);
    const compensation = await service
      .from("financial_compensations")
      .select("amount,reason,original_id")
      .eq("operation_id", attempts[0].data.operation_id)
      .single();
    assert.ifError(compensation.error);
    assert.equal(compensation.data.amount, 100);
    assert.equal(compensation.data.original_id, posted.data.sale_id);
    const employeeActor = await signedIn(employee);
    const denied = await employeeActor.rpc("annul_financial_document", {
      p_request: { ...annulRequest, idempotency_key: crypto.randomUUID() },
    });
    assert.equal(denied.error?.code, "42501");
    const deletion = await employeeActor.from("sales").delete().eq("id", posted.data.sale_id);
    assert.ok(deletion.error);
    const audit = await service
      .from("financial_audit_events")
      .select("event_type,actor_id,entity_id")
      .eq("operation_id", attempts[0].data.operation_id)
      .single();
    assert.ifError(audit.error);
    assert.equal(audit.data.event_type, "financial_annulment");
    assert.equal(audit.data.actor_id, admin.id);
    assert.equal(audit.data.entity_id, posted.data.sale_id);
  });

  test("purchase annulment rejects insufficient remaining stock, then reverses stock once", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    const purchase = await actor.rpc("post_purchase", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        supplier_name: `Synthetic CHG-08 ${suffix}`,
        item_id: itemId,
        quantity: 2,
        unit_cost: "4.00",
        restock: true,
        payment_type: "contado",
      },
    });
    assert.ifError(purchase.error);
    const sale = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [
          { item_id: itemId, quantity: before.data.quantity + 1, expected_unit_price: "100.00" },
        ],
      },
    });
    assert.ifError(sale.error);
    const key = crypto.randomUUID();
    const blocked = await actor.rpc("annul_financial_document", {
      p_request: {
        idempotency_key: key,
        document_type: "purchase",
        document_id: purchase.data.purchase_id,
        reason: "Synthetic stock shortage",
      },
    });
    assert.equal(blocked.error?.code, "23514");
    const unchanged = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(unchanged.data.quantity, 1);
    const added = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        reason: "Synthetic stock reconciliation",
      },
    });
    assert.ifError(added.error);
    const annulled = await actor.rpc("annul_financial_document", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        document_type: "purchase",
        document_id: purchase.data.purchase_id,
        reason: "Synthetic purchase correction",
      },
    });
    assert.ifError(annulled.error);
    const finalStock = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(finalStock.data.quantity, 0);
    const original = await service
      .from("purchases")
      .select("total,voided_at,void_reason")
      .eq("id", purchase.data.purchase_id)
      .single();
    assert.ifError(original.error);
    assert.equal(original.data.total, 8);
    assert.equal(original.data.void_reason, "Synthetic purchase correction");
    assert.ok(original.data.voided_at);
  });

  test("full payment reversal preserves payment history and permits balance-safe annulment", async () => {
    const actor = await signedIn(admin);
    const seeded = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: itemId,
        delta: 1,
        reason: "Synthetic payment reversal stock",
      },
    });
    assert.ifError(seeded.error);
    const posted = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "credito",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(posted.error);
    const paid = await actor.rpc("post_credit_payment", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        credit_type: "client",
        credit_id: posted.data.client_credit_id,
        amount: "25.00",
      },
    });
    assert.ifError(paid.error);
    const rejected = await actor.rpc("annul_financial_document", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        document_type: "sale",
        document_id: posted.data.sale_id,
        reason: "Before payment reversal",
      },
    });
    assert.equal(rejected.error?.code, "23514");
    const reversed = await actor.rpc("reverse_credit_payment", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        payment_id: paid.data.payment_id,
        reason: "Synthetic reconciliation",
      },
    });
    assert.ifError(reversed.error);
    const net = await service
      .from("client_credits")
      .select("total,paid,balance,voided_principal,status")
      .eq("id", posted.data.client_credit_id)
      .single();
    assert.ifError(net.error);
    assert.deepEqual(net.data, {
      total: 100,
      paid: 0,
      balance: 100,
      voided_principal: 0,
      status: "pendiente",
    });
    const annulled = await actor.rpc("annul_financial_document", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        document_type: "sale",
        document_id: posted.data.sale_id,
        reason: "Synthetic after reversal",
      },
    });
    assert.ifError(annulled.error);
    const finalCredit = await service
      .from("client_credits")
      .select("total,paid,balance,voided_principal,status")
      .eq("id", posted.data.client_credit_id)
      .single();
    assert.deepEqual(finalCredit.data, {
      total: 100,
      paid: 0,
      balance: 0,
      voided_principal: 100,
      status: "anulada",
    });
    const history = await service
      .from("credit_payments")
      .select("id,amount")
      .eq("id", paid.data.payment_id)
      .single();
    assert.ifError(history.error);
    assert.equal(history.data.amount, 25);
  });

  test("expense posting is audited, direct mutation is denied, and authorized annulment preserves it", async () => {
    const actor = await signedIn(admin);
    const key = crypto.randomUUID();
    const expenseRequest = {
      idempotency_key: key,
      concept: "Synthetic audit expense",
      category: "otros",
      amount: "8.50",
      payment_method: "efectivo",
      beneficiary: "Synthetic fixture",
      date: "2026-10-22",
    };
    const posted = await actor.rpc("post_expense", { p_request: expenseRequest });
    assert.ifError(posted.error);
    const retry = await actor.rpc("post_expense", { p_request: expenseRequest });
    assert.ifError(retry.error);
    assert.deepEqual(retry.data, posted.data);
    const persistedRows = await service
      .from("expenses")
      .select("id")
      .eq("id", posted.data.expense_id);
    assert.ifError(persistedRows.error);
    assert.equal(persistedRows.data.length, 1);
    const audit = await service
      .from("financial_audit_events")
      .select("actor_id,event_type,entity_id")
      .eq("operation_id", posted.data.operation_id)
      .single();
    assert.ifError(audit.error);
    assert.equal(audit.data.actor_id, admin.id);
    assert.equal(audit.data.event_type, "expense");
    assert.equal(audit.data.entity_id, posted.data.expense_id);
    const directUpdate = await actor
      .from("expenses")
      .update({ amount: 1 })
      .eq("id", posted.data.expense_id);
    assert.ok(directUpdate.error);
    const annulled = await actor.rpc("annul_financial_document", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        document_type: "expense",
        document_id: posted.data.expense_id,
        reason: "Synthetic local expense correction",
      },
    });
    assert.ifError(annulled.error);
    const original = await service
      .from("expenses")
      .select("amount,status,void_reason,voided_by")
      .eq("id", posted.data.expense_id)
      .single();
    assert.ifError(original.error);
    assert.deepEqual(original.data, {
      amount: 8.5,
      status: "anulado",
      void_reason: "Synthetic local expense correction",
      voided_by: admin.id,
    });
  });

  test("audit insertion failure rolls back the financial operation and its stock change", async () => {
    const actor = await signedIn(admin);
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    const key = crypto.randomUUID();
    directPostgres(
      `CREATE OR REPLACE FUNCTION public.chg08_test_reject_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit failure'; END $$; CREATE TRIGGER chg08_test_reject_audit BEFORE INSERT ON public.financial_audit_events FOR EACH ROW EXECUTE FUNCTION public.chg08_test_reject_audit();`,
    );
    try {
      const failed = await actor.rpc("adjust_inventory", {
        p_request: {
          idempotency_key: key,
          item_id: itemId,
          delta: 1,
          reason: "Injected audit rollback",
        },
      });
      assert.ok(failed.error);
    } finally {
      directPostgres(
        "DROP TRIGGER IF EXISTS chg08_test_reject_audit ON public.financial_audit_events; DROP FUNCTION IF EXISTS public.chg08_test_reject_audit();",
      );
    }
    const after = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(after.data.quantity, before.data.quantity);
    const operation = await service
      .from("business_operations")
      .select("id")
      .eq("actor_id", admin.id)
      .eq("operation_type", "inventory_adjustment")
      .eq("idempotency_key", key);
    assert.equal(operation.data.length, 0);
  });

  test("walk-in cash sales snapshot the entered name without linking clients and reject credit atomically", async () => {
    const actor = await signedIn(employee);
    const item = await service
      .from("inventory")
      .insert({
        sku: "CHG34-" + suffix,
        kind: "joya",
        name: "CHG34 synthetic item " + suffix,
        category: "otro",
        cost_price: 40,
        price: 100.05,
        quantity: 0,
        tax_classification: "gravado",
      })
      .select("id")
      .single();
    assert.ifError(item.error);
    const walkInItemId = item.data.id;
    extraSalesItems.push(walkInItemId);
    const seededStock = await (
      await signedIn(admin)
    ).rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: walkInItemId,
        delta: 3,
        reason: "Synthetic CHG-34 walk-in sale fixture stock",
      },
    });
    assert.ifError(seededStock.error);
    const name = "CHG34 Mostrador " + suffix;
    const sameNameClient = await service.from("clients").insert({ name }).select("id").single();
    assert.ifError(sameNameClient.error);
    extraClients.push(sameNameClient.data.id);
    const snapshot = await service
      .from("settings")
      .select("tax_calculation_enabled")
      .eq("id", testSettings.id)
      .single();
    assert.ifError(snapshot.error);
    const enabledPolicy = await service
      .from("settings")
      .update({ tax_calculation_enabled: true })
      .eq("id", testSettings.id);
    assert.ifError(enabledPolicy.error);

    try {
      const firstRequest = {
        idempotency_key: crypto.randomUUID(),
        client_id: null,
        walk_in_name: name,
        payment_type: "contado",
        lines: [{ item_id: walkInItemId, quantity: 1, expected_unit_price: "100.05" }],
      };
      const first = await actor.rpc("post_sale", { p_request: firstRequest });
      assert.ifError(first.error);
      assert.equal(first.data.client_id, null);
      assert.equal(first.data.client_name_snapshot, name);
      assert.equal(first.data.subtotal, "100.05");
      assert.equal(first.data.tax, "18.01");
      assert.equal(first.data.total, "118.06");

      const replay = await actor.rpc("post_sale", { p_request: firstRequest });
      assert.ifError(replay.error);
      assert.deepEqual(replay.data, first.data);

      const second = await actor.rpc("post_sale", {
        p_request: { ...firstRequest, idempotency_key: crypto.randomUUID() },
      });
      assert.ifError(second.error);
      assert.notEqual(second.data.sale_id, first.data.sale_id);
      assert.equal(second.data.client_id, null);
      assert.equal(second.data.client_name_snapshot, name);
      const stockedAfterWalkIns = await service
        .from("inventory")
        .select("quantity")
        .eq("id", walkInItemId)
        .single();
      assert.ifError(stockedAfterWalkIns.error);
      assert.equal(stockedAfterWalkIns.data.quantity, 1);

      const clients = await service.from("clients").select("id").eq("name", name);
      assert.ifError(clients.error);
      assert.equal(clients.data.length, 1, "walk-in posting never creates a client row");

      const history = await actor.rpc("search_sales_history", {
        p_search: name,
        p_page: 1,
      });
      assert.ifError(history.error);
      assert.equal(history.data.total_count, 2);
      assert.ok(
        history.data.records.every(
          (record) =>
            record.client_name === name &&
            record.client_name_snapshot === name &&
            record.client_id === null &&
            record.payment_allocations.length === 1 &&
            record.payment_allocations[0].method === "efectivo",
        ),
      );

      const beforeCredit = await service
        .from("sales")
        .select("id")
        .eq("client_name_snapshot", name);
      assert.ifError(beforeCredit.error);
      const beforeStock = await service
        .from("inventory")
        .select("quantity")
        .eq("id", walkInItemId)
        .single();
      assert.ifError(beforeStock.error);
      const creditKey = crypto.randomUUID();
      const rejectedCredit = await actor.rpc("post_sale", {
        p_request: {
          idempotency_key: creditKey,
          client_id: null,
          walk_in_name: name,
          payment_type: "credito",
          due_date: "2026-12-31",
          lines: [{ item_id: walkInItemId, quantity: 1, expected_unit_price: "100.05" }],
        },
      });
      assert.equal(rejectedCredit.error?.code, "23514");

      const afterCredit = await service.from("sales").select("id").eq("client_name_snapshot", name);
      assert.equal(afterCredit.data.length, beforeCredit.data.length);
      const afterStock = await service
        .from("inventory")
        .select("quantity")
        .eq("id", walkInItemId)
        .single();
      assert.equal(afterStock.data.quantity, beforeStock.data.quantity);
      const rejectedOperation = await service
        .from("business_operations")
        .select("id")
        .eq("actor_id", employee.id)
        .eq("idempotency_key", creditKey);
      assert.equal(rejectedOperation.data.length, 0);

      const blankNameKey = crypto.randomUUID();
      const blankNameRequest = {
        idempotency_key: blankNameKey,
        client_id: null,
        walk_in_name: "   ",
        payment_type: "contado",
        lines: [{ item_id: walkInItemId, quantity: 1, expected_unit_price: "100.05" }],
      };
      const blankName = await actor.rpc("post_sale", {
        p_request: blankNameRequest,
      });
      assert.ifError(blankName.error);
      assert.equal(blankName.data.client_id, null);
      assert.equal(blankName.data.client_name_snapshot, "Consumidor final");
      assert.equal(blankName.data.payment_allocations[0].method, "efectivo");
      const blankReplay = await actor.rpc("post_sale", {
        p_request: {
          ...blankNameRequest,
          client_id: null,
          walk_in_name: null,
        },
      });
      assert.ifError(blankReplay.error);
      assert.equal(blankReplay.data.sale_id, blankName.data.sale_id);
    } finally {
      await service
        .from("settings")
        .update({ tax_calculation_enabled: snapshot.data.tax_calculation_enabled })
        .eq("id", testSettings.id);
    }
  });

  test("mixed sale allocations are exact, canonical for idempotency, partial-credit safe and permission protected", async () => {
    const actor = await signedIn(employee);
    const seeded = await service.from("inventory").update({ quantity: 8 }).eq("id", itemId);
    assert.ifError(seeded.error);
    const key = crypto.randomUUID();
    const request = {
      idempotency_key: key,
      client_id: clientId,
      payment_type: "contado",
      payment_allocations: [
        { method: "tarjeta", amount: "60.00" },
        { method: "efectivo", amount: "40.00" },
      ],
      lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
    };
    const sale = await actor.rpc("post_sale", { p_request: request });
    assert.ifError(sale.error);
    assert.equal(sale.data.total, "100.00");
    assert.deepEqual(sale.data.payment_allocations, [
      { method: "efectivo", amount: "40.00" },
      { method: "tarjeta", amount: "60.00" },
    ]);

    const replay = await actor.rpc("post_sale", {
      p_request: { ...request, payment_allocations: [...request.payment_allocations].reverse() },
    });
    assert.ifError(replay.error);
    assert.deepEqual(replay.data, sale.data);

    const allocations = await service
      .from("sale_payment_allocations")
      .select("method,amount")
      .eq("sale_id", sale.data.sale_id)
      .order("method");
    assert.ifError(allocations.error);
    assert.deepEqual(allocations.data, [
      { method: "efectivo", amount: 40 },
      { method: "tarjeta", amount: 60 },
    ]);
    const history = await actor.rpc("search_sales_history", {
      p_search: sale.data.receipt_no,
      p_page: 1,
    });
    assert.ifError(history.error);
    assert.deepEqual(history.data.records[0].payment_allocations, sale.data.payment_allocations);

    const historical = await service
      .from("sales")
      .insert({
        receipt_no: `GS-LEGACY-${suffix}`,
        client_id: clientId,
        subtotal: 7.25,
        tax_rate: 0,
        tax: 0,
        total: 7.25,
        payment_type: "contado",
        tax_policy_version: "chg25-test-fixture",
        tax_calculation_enabled: false,
        tax_receipt_mode: "internal",
      })
      .select("id")
      .single();
    assert.ifError(historical.error);
    extraLegacySales.push(historical.data.id);
    const legacyHistory = await actor.rpc("search_sales_history", {
      p_search: `GS-LEGACY-${suffix}`,
      p_page: 1,
    });
    assert.ifError(legacyHistory.error);
    assert.deepEqual(legacyHistory.data.records[0].payment_allocations, []);

    const directInsert = await actor.from("sale_payment_allocations").insert({
      sale_id: sale.data.sale_id,
      method: "transferencia",
      amount: 1,
    });
    assert.equal(directInsert.error?.code, "42501");
    const directUpdate = await actor
      .from("sale_payment_allocations")
      .update({ amount: 1 })
      .eq("sale_id", sale.data.sale_id);
    assert.equal(directUpdate.error?.code, "42501");
    const directDelete = await actor
      .from("sale_payment_allocations")
      .delete()
      .eq("sale_id", sale.data.sale_id);
    assert.equal(directDelete.error?.code, "42501");
    const adminRead = await (
      await signedIn(admin)
    )
      .from("sale_payment_allocations")
      .select("method,amount")
      .eq("sale_id", sale.data.sale_id);
    assert.ifError(adminRead.error);
    assert.equal(adminRead.data.length, 2);
    const forbiddenRead = await (
      await signedIn(noSalesEmployee)
    )
      .from("sale_payment_allocations")
      .select("sale_id,method,amount");
    assert.ifError(forbiddenRead.error);
    assert.equal(forbiddenRead.data.length, 0);

    const changed = await actor.rpc("post_sale", {
      p_request: {
        ...request,
        payment_allocations: [
          { method: "efectivo", amount: "39.00" },
          { method: "tarjeta", amount: "61.00" },
        ],
      },
    });
    assert.equal(changed.error?.code, "23505");

    const creditKey = crypto.randomUUID();
    const mixedCredit = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: creditKey,
        client_id: clientId,
        payment_allocations: [
          { method: "credito", amount: "25.00" },
          { method: "efectivo", amount: "75.00" },
        ],
        due_date: "2027-01-05",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(mixedCredit.error);
    assert.equal(mixedCredit.data.payment_type, "credito");
    assert.equal(mixedCredit.data.credit_amount, "25.00");
    const credit = await service
      .from("client_credits")
      .select("total,paid,balance,due_date")
      .eq("id", mixedCredit.data.client_credit_id)
      .single();
    assert.ifError(credit.error);
    assert.deepEqual(credit.data, { total: 25, paid: 0, balance: 25, due_date: "2027-01-05" });
    const immediatePayments = await service
      .from("credit_payments")
      .select("id")
      .eq("client_credit_id", mixedCredit.data.client_credit_id);
    assert.ifError(immediatePayments.error);
    assert.equal(immediatePayments.data.length, 0);

    const transferOnly = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_allocations: [{ method: "transferencia", amount: "100.00" }],
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(transferOnly.error);
    assert.deepEqual(transferOnly.data.payment_allocations, [
      { method: "transferencia", amount: "100.00" },
    ]);

    const beforeInvalid = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.ifError(beforeInvalid.error);
    for (const paymentAllocations of [
      [{ method: "efectivo", amount: "99.99" }],
      [{ method: "efectivo", amount: "100.001" }],
      [
        { method: "efectivo", amount: "50.00" },
        { method: "efectivo", amount: "50.00" },
      ],
      [{ method: "otro", amount: "100.00" }],
    ]) {
      const invalid = await actor.rpc("post_sale", {
        p_request: {
          idempotency_key: crypto.randomUUID(),
          client_id: clientId,
          payment_allocations: paymentAllocations,
          lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
        },
      });
      assert.ok(invalid.error);
    }
    const walkInCredit = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: null,
        walk_in_name: "Synthetic walk-in",
        payment_allocations: [{ method: "credito", amount: "100.00" }],
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.equal(walkInCredit.error?.code, "23514");
    const afterInvalid = await service
      .from("inventory")
      .select("quantity")
      .eq("id", itemId)
      .single();
    assert.equal(afterInvalid.data.quantity, beforeInvalid.data.quantity);
  });

  test("allocation totals match the server recalculated line-level ITBIS amount", async () => {
    const actor = await signedIn(employee);
    const settings = await service.from("settings").select("tax_calculation_enabled").single();
    assert.ifError(settings.error);
    const item = await service
      .from("inventory")
      .select("quantity,tax_classification")
      .eq("id", itemId)
      .single();
    assert.ifError(item.error);

    try {
      const enabled = await service
        .from("settings")
        .update({ tax_calculation_enabled: true })
        .eq("id", testSettings.id);
      assert.ifError(enabled.error);
      const taxable = await service
        .from("inventory")
        .update({ quantity: Math.max(item.data.quantity, 1), tax_classification: "gravado" })
        .eq("id", itemId);
      assert.ifError(taxable.error);

      const sale = await actor.rpc("post_sale", {
        p_request: {
          idempotency_key: crypto.randomUUID(),
          client_id: clientId,
          payment_allocations: [
            { method: "efectivo", amount: "100.00" },
            { method: "tarjeta", amount: "18.00" },
          ],
          lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
        },
      });
      assert.ifError(sale.error);
      assert.equal(sale.data.subtotal, "100.00");
      assert.equal(sale.data.tax, "18.00");
      assert.equal(sale.data.total, "118.00");
      assert.deepEqual(sale.data.payment_allocations, [
        { method: "efectivo", amount: "100.00" },
        { method: "tarjeta", amount: "18.00" },
      ]);
    } finally {
      await service
        .from("settings")
        .update({ tax_calculation_enabled: settings.data.tax_calculation_enabled })
        .eq("id", testSettings.id);
      await service
        .from("inventory")
        .update({ quantity: item.data.quantity, tax_classification: item.data.tax_classification })
        .eq("id", itemId);
    }
  });

  test("post_sale rejects anonymous and non-sales callers before creating walk-in records", async () => {
    const name = "CHG34 unauthorized " + suffix;
    const before = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.ifError(before.error);
    const request = {
      idempotency_key: crypto.randomUUID(),
      client_id: null,
      walk_in_name: name,
      payment_type: "contado",
      lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
    };
    const anonymous = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const anonymousResult = await anonymous.rpc("post_sale", { p_request: request });
    assert.ok(anonymousResult.error, "anonymous RPC calls must be rejected");

    const unauthorized = await signedIn(noSalesEmployee);
    const unauthorizedResult = await unauthorized.rpc("post_sale", {
      p_request: { ...request, idempotency_key: crypto.randomUUID() },
    });
    assert.equal(unauthorizedResult.error?.code, "42501");

    const rows = await service.from("sales").select("id").eq("client_name_snapshot", name);
    assert.ifError(rows.error);
    assert.equal(rows.data.length, 0);
    const after = await service.from("inventory").select("quantity").eq("id", itemId).single();
    assert.equal(after.data.quantity, before.data.quantity);
  });

  test("registered sales retain their UUID and snapshot when the client name changes", async () => {
    const actor = await signedIn(employee);
    const beforeClient = await service.from("clients").select("name").eq("id", clientId).single();
    assert.ifError(beforeClient.error);
    const sale = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: itemId, quantity: 1, expected_unit_price: "100.00" }],
      },
    });
    assert.ifError(sale.error);
    assert.equal(sale.data.client_id, clientId);
    assert.equal(sale.data.client_name_snapshot, beforeClient.data.name);

    try {
      const rename = await service
        .from("clients")
        .update({ name: "CHG34 renamed " + suffix })
        .eq("id", clientId);
      assert.ifError(rename.error);
      const persisted = await service
        .from("sales")
        .select("client_id,client_name_snapshot")
        .eq("id", sale.data.sale_id)
        .single();
      assert.deepEqual(persisted.data, {
        client_id: clientId,
        client_name_snapshot: beforeClient.data.name,
      });
      const history = await actor.rpc("search_sales_history", {
        p_search: beforeClient.data.name,
        p_page: 1,
      });
      assert.ifError(history.error);
      assert.ok(
        history.data.records.some(
          (record) =>
            record.id === sale.data.sale_id &&
            record.client_name === beforeClient.data.name &&
            record.client_name_snapshot === beforeClient.data.name,
        ),
      );
    } finally {
      await service.from("clients").update({ name: beforeClient.data.name }).eq("id", clientId);
    }
  });
});
