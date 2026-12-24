import { expect, test } from "@playwright/test";
import { resolveReportPeriod } from "../../src/lib/reportPeriods.js";

const adminId = "a2000000-0000-4000-8000-000000000001";
const settingsId = "00000000-0000-0000-0000-000000000001";
const profile = {
  username: "layout-admin",
  name: "Admin QA",
  phone: null,
  role: "admin",
  permissions: [],
  active: true,
  auth_user_id: adminId,
  password_change_required: false,
};
const inventory = Array.from({ length: 30 }, (_, index) => ({
  id: `a2000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  sku: `LAY-${String(index + 1).padStart(3, "0")}`,
  name: `Producto de prueba ${String(index + 1).padStart(2, "0")}`,
  category: index % 2 ? "Cuidado capilar" : "Accesorios",
  description: "Producto sintético de QA",
  brand: "QA",
  presentation: "Unidad",
  unit: "unidad",
  attributes: {},
  is_active: true,
  cost_price: "40.00",
  price: "100.00",
  quantity: 12,
  tax_classification: "exento",
  created_at: "2026-12-01T12:00:00Z",
  updated_at: "2026-12-01T12:00:00Z",
}));
const settings = {
  id: settingsId,
  business_name: "GRACE SUPPLY",
  business_address: "Santo Domingo, República Dominicana",
  business_phone: "+1 (809) 000-0000",
  tax_rate: 18,
  tax_calculation_enabled: false,
  tax_policy_status: "approved",
  tax_prices_include: false,
  tax_policy_version: "v1",
  tax_policy_approved_at: "2026-12-01T12:00:00Z",
  tax_policy_approved_by: adminId,
  tax_receipt_mode: "internal",
  cash_control_enabled: false,
  currency: "DOP",
  label_width_mm: 50,
  label_height_mm: 30,
  label_bar_width: 2,
  label_bar_height: 50,
  label_show_price: true,
};

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function currentBusinessDate() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Santo_Domingo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const result = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${result.year}-${result.month}-${result.day}`;
}

function reportFor(periodType, anchorDate) {
  const range = resolveReportPeriod(periodType, anchorDate);
  const start = new Date(`${range.startDate}T00:00:00Z`);
  const count = range.bucketCount;
  const buckets = Array.from({ length: count }, (_, index) => {
    const date = new Date(start);
    if (periodType === "year") date.setUTCMonth(index);
    else if (periodType === "month") date.setUTCDate(date.getUTCDate() + index * 7);
    else date.setUTCDate(date.getUTCDate() + index);
    const startDate = date.toISOString().slice(0, 10);
    return {
      startDate:
        periodType === "month" && startDate < range.startDate ? range.startDate : startDate,
      label: periodType === "week" ? `Día ${index + 1}` : `Grupo ${index + 1}`,
      salesSubtotal: index === 0 ? "700.00" : "0.00",
      operatingExpenses: index === 0 ? "120.00" : "0.00",
    };
  });
  const expenseCategories = Array.from({ length: 12 }, (_, index) => ({
    category: `categoria_${String(index + 1).padStart(2, "0")}`,
    label: `Categoría sintética con etiqueta extensa ${index + 1}`,
    amount: "10.00",
  }));
  return {
    period: { type: periodType, anchorDate, ...range },
    generatedAt: new Date().toISOString(),
    hasMovements: true,
    metrics: {
      salesSubtotal: "700.00",
      operatingExpenses: "120.00",
      merchandisePurchases: "350.00",
      salesTax: "126.00",
    },
    buckets,
    expenseCategories,
  };
}

async function signInSyntheticAdmin(
  page,
  { inventoryProfile = profile, inventoryMode, save } = {},
) {
  const tokenNow = Math.floor(Date.now() / 1000);
  const accessToken = `${base64Url({ alg: "HS256", typ: "JWT" })}.${base64Url({
    sub: adminId,
    aud: "authenticated",
    role: "authenticated",
    exp: tokenNow + 3600,
  })}.${base64Url({ synthetic: true })}`;
  await page.route("**/auth/v1/user", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        id: adminId,
        email: "layout-admin@example.test",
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
    if (table === "user_profiles") data = [inventoryProfile];
    if (table === "settings") data = [settings];
    if (table === "inventory") {
      const mode = inventoryMode?.();
      if (mode === "error") {
        await route.fulfill({
          status: 500,
          contentType: "application/json",
          body: JSON.stringify({ code: "XX000", message: "Synthetic inventory failure" }),
        });
        return;
      }
      data = mode === "empty" ? [] : inventory;
    }
    if (url.pathname.endsWith("/rpc/get_business_report")) {
      const body = route.request().postDataJSON();
      data = reportFor(body.p_period_type, body.p_anchor_date);
    } else if (table === "save_sales_tax_v1" && save) {
      data = save(route.request().postDataJSON().p_request);
    } else if (url.pathname.includes("/rpc/")) {
      data = { records: [], total_count: 0 };
    }
    if (route.request().headers().accept?.includes("vnd.pgrst.object") && Array.isArray(data)) {
      data = data[0] ?? null;
    }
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
  const authError = await page.evaluate(async (token) => {
    const { supabase } = await import("/src/lib/supabase.ts");
    const { error } = await supabase.auth.setSession({
      access_token: token,
      refresh_token: "synthetic-layout-refresh-token",
    });
    return error?.message ?? null;
  }, accessToken);
  expect(authError).toBeNull();
  await page.waitForURL("**/dashboard");
}

test("settings preserves edits across tabs and validates before saving", async ({ page }) => {
  test.setTimeout(60_000);
  const writes = [];
  await signInSyntheticAdmin(page, {
    save(patch) {
      writes.push(patch);
      return { ...settings, ...patch };
    },
  });
  await page.goto("/settings");
  const name = page.getByRole("textbox", { name: "Nombre del negocio" });
  const submit = page.getByRole("button", { name: "Guardar ajustes" });
  await expect(name).toHaveValue(settings.business_name);
  await name.clear();
  await submit.click();
  await expect(page.getByText("Escribe el nombre del negocio.")).toBeVisible();
  expect(writes).toHaveLength(0);
  await name.fill("Grace Supply QA");
  await page.getByRole("tab", { name: "Etiquetas" }).click();
  await page.getByRole("tab", { name: "Negocio" }).click();
  await expect(name).toHaveValue("Grace Supply QA");
  await submit.click();
  await expect(page.getByText("Ajustes del negocio guardados")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].business_name).toBe("Grace Supply QA");
});

test("inventory distinguishes an empty catalog from a failed read and preserves row access", async ({
  page,
}) => {
  let mode = "empty";
  await signInSyntheticAdmin(page, {
    inventoryMode: () => mode,
    inventoryProfile: { ...profile, role: "employee", permissions: ["dashboard", "inventory"] },
  });
  await page.goto("/inventory");
  await expect(page.getByText(/Aún no hay productos/)).toBeVisible();
  mode = "error";
  await page.reload();
  await expect(page.getByText(/No se pudo cargar el catálogo/)).toBeVisible();
  mode = "loaded";
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("button", { name: "Editar Producto de prueba 01" })).toBeVisible();
  await page.getByRole("button", { name: "Editar Producto de prueba 01" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: "Editar producto" })).toBeVisible();
  await expect(dialog.getByLabel(/precio de venta/i)).toBeDisabled();
});

async function expectNoDocumentOverflow(page, width, height, routeName) {
  const measurements = await page.evaluate(() => {
    const root = document.querySelector(".module-no-scroll-root");
    const content = document.querySelector("main > div");
    return {
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
      documentHeight: document.documentElement.scrollHeight,
      viewportHeight: document.documentElement.clientHeight,
      shellHeight: content?.clientHeight ?? 0,
      shellScrollHeight: content?.scrollHeight ?? 0,
      rootHeight: root?.clientHeight ?? 0,
      rootScrollHeight: root?.scrollHeight ?? 0,
    };
  });
  const details = `${routeName} ${width}x${height} ${JSON.stringify(measurements)}`;
  expect(measurements.documentWidth, `${details} horizontal`).toBeLessThanOrEqual(width);
  expect(measurements.documentHeight, `${details} document`).toBeLessThanOrEqual(height + 1);
  expect(
    measurements.shellScrollHeight,
    `${routeName} ${width}x${height} shell`,
  ).toBeLessThanOrEqual(measurements.shellHeight + 1);
  expect(
    measurements.rootScrollHeight,
    `${routeName} ${width}x${height} module`,
  ).toBeLessThanOrEqual(measurements.rootHeight + 1);
  return measurements;
}

test("settings, reports, and inventory fit the approved desktop viewports", async ({ page }) => {
  test.setTimeout(90_000);
  await signInSyntheticAdmin(page);
  const layouts = [];

  await page.goto("/settings");
  const businessName = page.getByRole("textbox", { name: "Nombre del negocio" });
  await businessName.fill("Grace QA — pendiente");
  await page.getByRole("tab", { name: "Etiquetas" }).click();
  await page.getByRole("tab", { name: "Negocio" }).click();
  await expect(businessName).toHaveValue("Grace QA — pendiente");

  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Ajustes" })).toBeVisible();
    for (const section of ["Negocio", "Etiquetas", "Caché local"]) {
      await page.getByRole("tab", { name: section }).click();
      layouts.push({
        module: `Ajustes/${section}`,
        ...(await expectNoDocumentOverflow(page, viewport.width, viewport.height, "Ajustes")),
      });
    }
    await page.screenshot({
      path: `test-results/no-scroll-settings-${viewport.width}x${viewport.height}.png`,
    });

    await page.goto("/reports");
    await expect(page.getByText("Ventas frente a gastos", { exact: true })).toBeVisible();
    await expect(page.getByText("Gastos por categoría", { exact: true })).toBeVisible();
    await expect(
      page.getByRole("navigation", { name: "Paginación de gastos por categoría" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Categorías siguientes" }).click();
    await expect(
      page.getByRole("navigation", { name: "Paginación de gastos por categoría" }),
    ).toContainText("2/3");
    await page.emulateMedia({ media: "print" });
    await expect(
      page.getByRole("region", { name: "Detalle completo de gastos por categoría" }),
    ).toBeVisible();
    await expect(page.locator(".reports-print-category-details tbody tr")).toHaveCount(12);
    const printedCategories = await page
      .locator(".reports-print-category-details tbody tr")
      .allTextContents();
    expect(printedCategories.every((row) => row.includes("10.00"))).toBe(true);
    const printedCategoryTotal = printedCategories.reduce((total, row) => {
      const amount = row.match(/(\d+\.\d{2})\s*$/)?.[1];
      return total + Number(amount ?? "NaN");
    }, 0);
    expect(printedCategoryTotal).toBe(120);
    await page.emulateMedia({ media: "screen" });
    layouts.push({
      module: "Reportes",
      ...(await expectNoDocumentOverflow(page, viewport.width, viewport.height, "Reportes")),
    });
    await page.screenshot({
      path: `test-results/no-scroll-reports-${viewport.width}x${viewport.height}.png`,
    });

    await page.goto("/inventory");
    await expect(page.getByRole("heading", { name: "Inventario de Productos" })).toBeVisible();
    await expect(page.locator(".inventory-table-wrap tbody tr")).toHaveCount(6);
    layouts.push({
      module: "Inventario",
      ...(await expectNoDocumentOverflow(page, viewport.width, viewport.height, "Inventario")),
    });
    await page.getByRole("button", { name: "Página siguiente" }).click();
    await expect(page.locator(".inventory-table-wrap tbody tr")).toHaveCount(6);
    await expect(page.locator(".inventory-pagination")).toContainText("2 / 5");
    await page.getByRole("textbox", { name: "Buscar en el catálogo" }).fill("LAY-023");
    await expect(page.locator(".inventory-table-wrap tbody tr")).toHaveCount(1);
    await expect(page.locator(".inventory-pagination")).toContainText("1 / 1");
    await expect(page.getByText("Producto de prueba 23")).toBeVisible();
    await page.screenshot({
      path: `test-results/no-scroll-inventory-${viewport.width}x${viewport.height}.png`,
    });
  }

  expect(layouts).toHaveLength(20);
});
