import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const enabled = process.env.CHG25_DISPOSABLE_TESTS === "1";
const url = process.env.LOCAL_SUPABASE_URL;
const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const container = process.env.LOCAL_SUPABASE_CONTAINER;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
const admin = {
  username: `chg25-admin-${suffix}`,
  email: `chg25-admin-${suffix}@example.test`,
  password: `Tax-${crypto.randomUUID()}-9a!`,
};

let service;
let actor;
let adminId;
let clientId;
let gravadoId;
let exentoId;
let pendienteId;
let originalSettings;
let scannerFixtureIds = [];

test.describe.serial("CHG-25 configurable ITBIS and internal receipts", () => {
  test.skip(!enabled, "CHG-25 browser tests require a disposable local stack.");

  test.beforeAll(async () => {
    if (!url || !anonKey || !serviceKey || !container) {
      throw new Error("CHG-25 requires explicit local Supabase variables.");
    }
    const host = new URL(url).hostname;
    if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
      throw new Error("CHG-25 refuses non-loopback Supabase URLs.");
    }
    if (!/^supabase_db_(?:chg25[a-z0-9]+|chg36print20261207)$/.test(container)) {
      throw new Error("CHG-25 refuses a non-disposable database container.");
    }
    service = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const settings = await service.from("settings").select("*").single();
    if (settings.error) throw settings.error;
    originalSettings = settings.data;
    const resetPolicy = await service
      .from("settings")
      .update({
        tax_rate: 18,
        tax_policy_approved: false,
        tax_calculation_enabled: false,
        tax_policy_status: "pending",
        tax_policy_version: null,
        tax_policy_approved_at: null,
        tax_policy_approved_by: null,
        tax_receipt_mode: "internal",
        tax_prices_include: false,
        tax_rounding_policy: "line_half_up",
      })
      .eq("id", settings.data.id);
    if (resetPolicy.error) throw resetPolicy.error;
    const created = await service.auth.admin.createUser({
      email: admin.email,
      password: admin.password,
      email_confirm: true,
    });
    if (created.error) throw created.error;
    adminId = created.data.user.id;
    const profile = await service.from("user_profiles").insert({
      auth_user_id: adminId,
      username: admin.username,
      name: "Synthetic CHG-25 administrator",
      role: "admin",
      permissions: ["dashboard", "clients", "inventory", "sales", "settings"],
      active: true,
    });
    if (profile.error) throw profile.error;
    actor = createClient(url, anonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const login = await actor.auth.signInWithPassword({
      email: admin.email,
      password: admin.password,
    });
    if (login.error) throw login.error;
    const client = await service
      .from("clients")
      .insert({ name: `CHG25 cliente ${suffix}` })
      .select("id")
      .single();
    if (client.error) throw client.error;
    clientId = client.data.id;
    for (const [classification, name] of [
      ["gravado", "Gravado"],
      ["exento", "Exento"],
      ["pendiente", "Pendiente"],
    ]) {
      const item = await service
        .from("inventory")
        .insert({
          sku: `CHG25-${classification}-${suffix}`,
          kind: "product",
          name: `CHG25 ${name} ${suffix}`,
          category: "otro",
          cost_price: 10,
          price: 100,
          quantity: 0,
          is_active: true,
          tax_classification: classification,
        })
        .select("id")
        .single();
      if (item.error) throw item.error;
      if (classification === "gravado") gravadoId = item.data.id;
      if (classification === "exento") exentoId = item.data.id;
      if (classification === "pendiente") pendienteId = item.data.id;
    }
    for (const itemId of [gravadoId, exentoId, pendienteId]) {
      const adjustment = await actor.rpc("adjust_inventory", {
        p_request: {
          idempotency_key: crypto.randomUUID(),
          item_id: itemId,
          delta: 2,
          expected_quantity: 0,
          reason: "Synthetic CHG-25 browser fixture",
        },
      });
      if (adjustment.error) throw adjustment.error;
    }
  });

  async function login(page) {
    await page.goto("/login");
    await expect(page.getByRole("button", { name: /Entrar al sistema/ })).toBeVisible({
      timeout: 15_000,
    });
    const usernameInput = page.locator("#username");
    const passwordInput = page.locator("#password");
    await expect(usernameInput).toBeVisible();
    await usernameInput.fill(admin.username);
    await passwordInput.fill(admin.password);
    await expect(usernameInput).toHaveValue(admin.username);
    await expect(passwordInput).toHaveValue(admin.password);
    await page.getByRole("button", { name: /Entrar al sistema/ }).click();
    await expect(page.getByRole("button", { name: /Cerrar sesi/ })).toBeVisible({
      timeout: 15_000,
    });
  }

  test("bloquea ventas pendientes y permite revisar la configuración administrativa", async ({
    page,
  }) => {
    await login(page);
    await page.goto("/sales");
    await expect(page.getByRole("alert").filter({ hasText: /Ventas bloqueadas/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Nueva venta/ })).toHaveCount(0);
    await page.goto("/settings");
    const taxToggle = page.getByRole("checkbox", { name: "Aplicar ITBIS" });
    await expect(taxToggle).toBeVisible();
    await expect(taxToggle).not.toBeChecked();
    await taxToggle.check();
    await page.getByRole("button", { name: "Guardar ajustes" }).click();
    await expect(page.getByText("Cambios confirmados.")).toBeVisible();
    await page.reload();
    await expect(page.getByRole("checkbox", { name: "Aplicar ITBIS" })).toBeChecked();
  });

  test("verifica modos ITBIS, clasificación pendiente, snapshots e idempotencia", async ({
    page,
  }) => {
    const approved = await actor.rpc("approve_sales_tax_policy", {
      p_request: {
        enabled: true,
        rate: 18,
        policy_version: `chg25-browser-${suffix}`,
        prices_include: false,
        receipt_mode: "internal",
        approve: true,
      },
    });
    if (approved.error) throw approved.error;
    const gravado = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: gravadoId, quantity: 1, expected_unit_price: 100 }],
      },
    });
    if (gravado.error) throw gravado.error;
    expect(Number(gravado.data.subtotal)).toBe(100);
    expect(Number(gravado.data.tax)).toBe(18);
    expect(Number(gravado.data.total)).toBe(118);
    const replay = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: gravado.data.operation_id,
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: gravadoId, quantity: 1, expected_unit_price: 100 }],
      },
    });
    expect(replay.error ?? null).toBeNull();
    const pending = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: pendienteId, quantity: 1, expected_unit_price: 100 }],
      },
    });
    expect(pending.error?.code).toBe("55000");
    const disabled = await actor.rpc("approve_sales_tax_policy", {
      p_request: {
        enabled: false,
        rate: 18,
        policy_version: `chg25-browser-disabled-${suffix}`,
        prices_include: false,
        receipt_mode: "internal",
        approve: true,
      },
    });
    if (disabled.error) throw disabled.error;
    const base = await actor.rpc("post_sale", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        client_id: clientId,
        payment_type: "contado",
        lines: [{ item_id: exentoId, quantity: 1, expected_unit_price: 100 }],
      },
    });
    if (base.error) throw base.error;
    expect(Number(base.data.tax)).toBe(0);
    expect(Number(base.data.total)).toBe(100);
    await login(page);
    await page.goto("/sales");
    await page
      .getByRole("button", { name: /Ver recibo/ })
      .first()
      .click();
    const receipt = page.locator("#receipt-print");
    await expect(receipt).toContainText(/GS-[A-F0-9]{12}/);
    await expect(receipt).not.toContainText(/RECIBO INTERNO|NO ES COMPROBANTE FISCAL/);
  });

  test("agrega por teclado HID, cancela sin escribir y confirma una venta sintética", async ({
    page,
  }, testInfo) => {
    const approved = await actor.rpc("approve_sales_tax_policy", {
      p_request: {
        enabled: true,
        rate: 18,
        policy_version: `barcode-${suffix}`,
        prices_include: false,
        receipt_mode: "internal",
        approve: true,
      },
    });
    if (approved.error) throw approved.error;
    const snapshot = async () => {
      const stock = await service.from("inventory").select("quantity").eq("id", gravadoId).single();
      const sales = await service.from("sales").select("id", { count: "exact", head: true });
      if (stock.error || sales.error) throw stock.error ?? sales.error;
      return { stock: stock.data.quantity, sales: sales.count };
    };
    const before = await snapshot();
    const stockSetup = await actor.rpc("adjust_inventory", {
      p_request: {
        idempotency_key: crypto.randomUUID(),
        item_id: gravadoId,
        delta: 3 - before.stock,
        expected_quantity: before.stock,
        reason: "Synthetic barcode test",
      },
    });
    if (stockSetup.error) throw stockSetup.error;
    const product = await service.from("inventory").select("sku").eq("id", gravadoId).single();
    const other = await service.from("inventory").select("sku").eq("id", exentoId).single();
    if (product.error || other.error) throw product.error ?? other.error;
    const fixtures = await service
      .from("inventory")
      .insert(
        [true, false].map((active) => ({
          sku: `SCAN-${active ? "ZERO" : "INACTIVE"}-${suffix}`,
          kind: "product",
          name: `Synthetic scanner fixture ${active}`,
          category: "otro",
          price: 100,
          quantity: 0,
          is_active: active,
          tax_classification: "exento",
        })),
      )
      .select("id,sku,is_active");
    if (fixtures.error) throw fixtures.error;
    scannerFixtureIds = fixtures.data.map((item) => item.id);
    const initial = await snapshot();
    await login(page);
    await page.goto("/sales");
    const open = () => page.getByRole("button", { name: "Nueva venta" }).click();
    const dialog = page.getByRole("dialog");
    const input = dialog.getByRole("textbox", { name: "Escanear producto" });
    const sku = product.data.sku;
    const scan = async (code) => {
      await input.focus();
      await page.keyboard.type(code);
      await page.keyboard.press("Enter");
    };
    await open();
    await expect(dialog.getByText("Cargando artículos activos y existencias…")).toHaveCount(0);
    await input.press("Enter");
    await scan("SKU-INEXISTENTE");
    await expect(page.getByText("Código de barras no encontrado")).toBeVisible();
    await input.fill(fixtures.data.find((item) => item.is_active).sku);
    await input.press("Enter");
    await expect(
      page.getByText("Este artículo activo no tiene existencia disponible."),
    ).toBeVisible();
    await input.fill(fixtures.data.find((item) => !item.is_active).sku);
    await input.press("Enter");
    await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
    await input.fill(sku);
    await input.press("Enter");
    await expect(input).toBeFocused();
    await expect(input).toHaveValue("");
    await input.evaluate((element, code) => {
      for (let i = 0; i < 3; i++) {
        element.value = code;
        element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
      }
    }, sku);
    await expect(page.getByText("La cantidad supera la existencia disponible")).toBeVisible();
    const quantity = dialog.getByRole("spinbutton", {
      name: `Cantidad de CHG25 Gravado ${suffix}`,
    });
    await expect(quantity).toHaveValue("3");
    await input.fill("");
    await scan(other.data.sku);
    await expect(dialog.getByRole("spinbutton")).toHaveCount(2);
    await dialog.getByRole("button", { name: `Quitar CHG25 Exento ${suffix}` }).click();
    await expect(dialog.getByRole("spinbutton")).toHaveCount(1);
    await expect(dialog.getByText("RD$354.00")).toBeVisible();
    await dialog.screenshot({ path: testInfo.outputPath("scanner.png"), animations: "disabled" });
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    expect(await snapshot()).toEqual(initial);

    await open();
    await dialog.locator("#sale-client").click();
    await page
      .getByRole("option")
      .filter({ hasText: `CHG25 cliente ${suffix}` })
      .click();
    await input.fill(sku);
    await input.press("Enter");
    await expect(quantity).toHaveValue("1");
    await dialog
      .getByRole("combobox")
      .filter({ hasText: "Selecciona producto para agregar" })
      .click();
    await page.getByRole("option").filter({ hasText: sku }).click();
    await dialog.getByRole("button", { name: "Agregar", exact: true }).click();
    await expect(quantity).toHaveValue("2");
    await dialog.getByRole("button", { name: `Quitar CHG25 Gravado ${suffix}` }).click();
    await scan(sku);
    await expect(quantity).toHaveValue("1");
    expect(await snapshot()).toEqual(initial);
    const posted = page.waitForResponse((response) => response.url().endsWith("/rpc/post_sale"));
    await dialog.getByRole("button", { name: "Confirmar venta" }).click();
    const response = await posted;
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(Number(result.total)).toBe(118);
    expect(Number(result.subtotal)).toBe(100);
    expect(Number(result.tax)).toBe(18);
    const persisted = await service
      .from("sales")
      .select("subtotal,tax,total,sale_lines(item_id,quantity,unit_price)")
      .eq("receipt_no", result.receipt_no)
      .single();
    if (persisted.error) throw persisted.error;
    expect(persisted.data).toEqual({
      subtotal: 100,
      tax: 18,
      total: 118,
      sale_lines: [{ item_id: gravadoId, quantity: 1, unit_price: 100 }],
    });
    expect(await snapshot()).toEqual({ stock: initial.stock - 1, sales: initial.sales + 1 });

    let lookupFails = false;
    const lookup = "**/rest/v1/sales_inventory_lookup*";
    await page.route(lookup, async (route) => {
      if (lookupFails) {
        await route.fulfill({ status: 503, json: { message: "Synthetic unavailable lookup" } });
        return;
      }
      const response = await route.fetch();
      const rows = await response.json();
      const item = rows.find((row) => row.sku === sku);
      await route.fulfill({ response, json: [...rows, { ...item, id: crypto.randomUUID() }] });
    });
    await page.goto("/sales");
    await open();
    await input.fill(sku);
    await input.press("Enter");
    await expect(
      page.getByText("El código de barras coincide con varios productos."),
    ).toBeVisible();
    await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
    await dialog.getByRole("button", { name: "Cancelar" }).click();
    lookupFails = true;
    await page.goto("/sales");
    await open();
    await expect(dialog.getByText("No se pudo cargar la información necesaria")).toBeVisible({
      timeout: 20_000,
    });
    await input.fill(sku);
    await input.press("Enter");
    await expect(page.getByText("No se pueden consultar los productos.")).toBeVisible();
    await expect(dialog.getByRole("spinbutton")).toHaveCount(0);
    expect(await snapshot()).toEqual({ stock: initial.stock - 1, sales: initial.sales + 1 });
  });

  test("limita el modal a tres filas en cinco resoluciones", async ({ page }, testInfo) => {
    const approved = await actor.rpc("approve_sales_tax_policy", {
      p_request: {
        enabled: true,
        rate: 18,
        policy_version: `scroll-${suffix}`,
        prices_include: false,
        receipt_mode: "internal",
        approve: true,
      },
    });
    if (approved.error) throw approved.error;
    await page.route("**/rest/v1/sales_inventory_lookup*", (route) =>
      route.fulfill({
        json: Array.from({ length: 50 }, (_, index) => ({
          id: crypto.randomUUID(),
          sku: `GS-${String(index + 1).padStart(3, "0")}`,
          name: `Producto de muestra ${index + 1} con nombre largo`,
          price: 100 + index,
          quantity: 20,
          tax_classification: "gravado",
        })),
      }),
    );
    await login(page);
    await page.goto("/sales");
    const dialog = page.getByRole("dialog", { name: "Nueva venta" });
    const scan = dialog.getByRole("textbox", { name: "Escanear producto" });
    const confirm = dialog.getByRole("button", { name: "Confirmar venta" });
    for (const [width, height] of [
      [1920, 1080],
      [1366, 768],
      [1280, 720],
      [1024, 768],
      [390, 844],
    ]) {
      await page.setViewportSize({ width, height });
      await page.getByRole("button", { name: "Nueva venta" }).click();
      await expect(dialog.getByText("Sin artículos agregados.")).toBeVisible();
      await scan.focus();
      let added = 0;
      let compactHeight = 0;
      for (const count of [1, 2, 3, 4, 10, 30, 50]) {
        await scan.evaluate(
          (element, { added, count }) => {
            for (let i = added; i < count; i++) {
              element.value = `GS-${String(i + 1).padStart(3, "0")}`;
              element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
            }
          },
          { added, count },
        );
        added = count;
        await expect(dialog.locator("tbody tr")).toHaveCount(count);
        await expect(scan).toBeFocused();
        const size = await dialog.evaluate((element) => {
          const region = element.querySelector(".sale-entry-products");
          const header = region.querySelector("thead").offsetHeight;
          const row = region.querySelector("tbody tr").offsetHeight;
          return {
            modal: element.clientHeight,
            outerScroll: element.scrollHeight,
            horizontalOverflow: element.scrollWidth - element.clientWidth,
            viewport: region.clientHeight,
            contents: region.scrollHeight,
            header,
            row,
          };
        });
        expect(size.viewport).toBe(size.header + Math.min(count, 3) * size.row);
        expect(size.contents > size.viewport).toBe(count > 3);
        expect(size.outerScroll).toBeLessThanOrEqual(size.modal + 1);
        expect(size.horizontalOverflow).toBeLessThanOrEqual(1);
        if (count === 3) compactHeight = size.modal;
        if (count > 3) expect(size.modal).toBe(compactHeight);
        if ([3, 30].includes(count) && [1366, 390].includes(width)) {
          await dialog.screenshot({
            path: testInfo.outputPath(`modal-${width}-${count}.png`),
            animations: "disabled",
          });
        }
      }
      const list = dialog.getByRole("region", { name: "Productos agregados" });
      const header = list.getByRole("columnheader", { name: "Producto" });
      const before = await header.boundingBox();
      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight;
      });
      const after = await header.boundingBox();
      expect(after.y).toBeCloseTo(before.y, 0);
      await expect(scan).toBeFocused();
      await expect(confirm).toBeInViewport({ ratio: 1 });
      await dialog.getByRole("button", { name: "Cancelar" }).click();
    }
  });

  test.afterAll(async () => {
    if (!service) return;
    if (originalSettings) {
      await service
        .from("settings")
        .update({
          tax_rate: originalSettings.tax_rate,
          tax_policy_approved: originalSettings.tax_policy_approved,
          tax_calculation_enabled: originalSettings.tax_calculation_enabled,
          tax_policy_status: originalSettings.tax_policy_status,
          tax_policy_version: originalSettings.tax_policy_version,
          tax_receipt_mode: originalSettings.tax_receipt_mode,
          tax_prices_include: originalSettings.tax_prices_include,
          tax_rounding_policy: originalSettings.tax_rounding_policy,
        })
        .eq("id", originalSettings.id);
    }
    for (const id of [pendienteId, exentoId, gravadoId, ...scannerFixtureIds])
      if (id) await service.from("inventory").delete().eq("id", id);
    if (clientId) await service.from("clients").delete().eq("id", clientId);
    if (adminId) {
      await service.from("user_profiles").delete().eq("auth_user_id", adminId);
      await service.auth.admin.deleteUser(adminId);
    }
  });
});
