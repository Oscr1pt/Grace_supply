import { expect, test } from "@playwright/test";

const adminId = "a1000000-0000-4000-8000-000000000001";
const settingsId = "00000000-0000-0000-0000-000000000001";
const adminProfile = {
  username: "pos-ui-admin",
  name: "POS UI Admin",
  phone: null,
  role: "admin",
  permissions: ["sales", "cash"],
  active: true,
  auth_user_id: adminId,
  password_change_required: false,
};
const products = Array.from({ length: 18 }, (_, index) => ({
  id: `b1000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  name: `Producto sintético ${String(index + 1).padStart(2, "0")}`,
  sku: `POS-${String(index + 1).padStart(3, "0")}`,
  quantity: 20,
  price: 125 + index,
  tax_classification: "exento",
}));

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

test("integrated POS keeps cart while switching tabs and fits supported desktop viewports", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const now = Math.floor(Date.now() / 1000);
  const token = `${base64Url({ alg: "HS256", typ: "JWT" })}.${base64Url({
    sub: adminId,
    aud: "authenticated",
    role: "authenticated",
    exp: now + 3600,
  })}.${base64Url({ synthetic: true })}`;

  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: adminId,
        email: "pos-ui@example.test",
        email_confirmed_at: new Date().toISOString(),
        app_metadata: { provider: "email", providers: ["email"] },
        user_metadata: {},
      }),
    }),
  );
  await page.route("**/functions/v1/manage-profile", (route) =>
    route.fulfill({ status: 200, contentType: "application/json", body: '{"profiles":[]}' }),
  );
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").at(-1);
    let data = [];
    if (table === "user_profiles") data = [adminProfile];
    if (table === "settings")
      data = [{ id: settingsId, currency: "DOP", tax_calculation_enabled: false }];
    if (table === "sales_posting_status")
      data = [{ tax_policy_approved: true, sales_posting_supported: true }];
    if (table === "sales_tax_preview_status")
      data = [{ tax_calculation_enabled: false, tax_rate: 18, tax_policy_status: "approved" }];
    if (table === "sales_client_lookup")
      data = [
        { id: "c1000000-0000-4000-8000-000000000001", name: "Cliente sintético", status: "activo" },
      ];
    if (table === "sales_inventory_lookup") data = products;
    if (url.pathname.includes("/rpc/")) data = { records: [], total_count: 0 };
    if (url.pathname.endsWith("/rpc/get_cash_control_status"))
      data = {
        enabled: true,
        business_date: "2026-12-23",
        session: {
          id: "cash-synthetic",
          business_date: "2026-12-23",
          status: "open",
          opening_amount: "0.00",
          opened_by: adminId,
          opened_by_name: "POS UI Admin",
          opened_at: "2026-12-23T12:00:00Z",
        },
      };
    const single = route.request().headers().accept?.includes("vnd.pgrst.object");
    if (single && Array.isArray(data)) data = data[0] ?? null;
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify(data),
    });
  });

  await page.goto("/login");
  await page.waitForFunction(() => {
    const button = [...document.querySelectorAll("button")].find((item) =>
      item.textContent?.includes("Entrar al sistema"),
    );
    return Boolean(button && !button.disabled);
  });
  const authResult = await page.evaluate(
    async ({ accessToken, refreshToken }) => {
      const { supabase } = await import("/src/lib/supabase.ts");
      const { error } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      return error?.message ?? null;
    },
    { accessToken: token, refreshToken: "synthetic-refresh-token" },
  );
  expect(authResult).toBeNull();
  await page.waitForURL("**/dashboard");
  await page.goto("/sales", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Venta actual" })).toBeVisible();
  await expect(page.getByLabel("Escanear producto")).toBeVisible();
  await expect(page.getByRole("button", { name: "Cuadrar caja" })).toBeVisible();
  const catalogSearch = page.getByRole("textbox", {
    name: "Buscar productos por nombre, SKU o código de barras",
  });
  await catalogSearch.fill("POS-007");
  await expect(page.locator(".pos-product-card")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Agregar Producto sintético 07/ })).toBeVisible();
  await catalogSearch.clear();
  const tabs = page.getByRole("navigation", { name: "Vistas de ventas" });

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    const productCard = page.getByRole("button", { name: /Agregar Producto sintético 01/ });
    const receivesPointer = await productCard.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return Boolean(hit && element.contains(hit));
    });
    expect(receivesPointer).toBe(true);
    await productCard.click();
    await expect(page.getByRole("region", { name: "Productos agregados" })).toBeVisible();
    await tabs.getByRole("button", { name: "Historial" }).click();
    await expect(page.getByText("Recibo #")).toBeVisible();
    await tabs.getByRole("button", { name: "Cuadres" }).click();
    await expect(page.getByRole("heading", { name: "Cuadres de caja" })).toBeVisible();
    await tabs.getByRole("button", { name: "Productos" }).click();

    const metrics = await page.evaluate(() => {
      const cart = document.querySelector(".sale-entry-products");
      return {
        viewport: document.documentElement.clientWidth,
        documentWidth: document.documentElement.scrollWidth,
        viewportHeight: document.documentElement.clientHeight,
        documentHeight: document.documentElement.scrollHeight,
        scrollHeight: cart?.scrollHeight ?? 0,
        clientHeight: cart?.clientHeight ?? 0,
        visibleCart: Boolean(cart && cart.clientHeight > 0),
        confirmVisible: Boolean(
          [...document.querySelectorAll("button")].find((button) =>
            button.textContent?.includes("Confirmar venta"),
          ),
        ),
      };
    });
    expect(metrics.documentWidth).toBeLessThanOrEqual(metrics.viewport);
    expect(metrics.documentHeight).toBeLessThanOrEqual(metrics.viewportHeight + 1);
    expect(metrics.visibleCart).toBe(true);
    expect(metrics.confirmVisible).toBe(true);
    await page.screenshot({
      path: `test-results/integrated-pos-${viewport.width}x${viewport.height}.png`,
    });
  }

  for (const product of ["02", "03", "04"]) {
    await page
      .getByRole("button", { name: new RegExp(`Agregar Producto sintético ${product}`) })
      .click();
  }
  const cart = page.getByRole("region", { name: "Productos agregados" });
  await expect(cart.locator("tbody tr")).toHaveCount(4);
  await expect(page.getByLabel("Cantidad de Producto sintético 01")).toHaveValue("4");
  const cartMetrics = await cart.evaluate((element) => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }));
  expect(cartMetrics.clientHeight).toBeLessThanOrEqual(164);
  expect(cartMetrics.scrollHeight).toBeGreaterThan(cartMetrics.clientHeight);
  await expect(page.getByRole("button", { name: "Confirmar venta" })).toBeVisible();
  await page.screenshot({ path: "test-results/integrated-pos-four-lines.png" });
});
