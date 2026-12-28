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
  { inventoryProfile = profile, inventoryMode, save, sale, saleLines, cashOpen = () => false } = {},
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
  let savedSettings = settings;
  await page.route("**/rest/v1/**", async (route) => {
    const url = new URL(route.request().url());
    const table = url.pathname.split("/").at(-1);
    let data = [];
    if (table === "user_profiles") data = [inventoryProfile];
    if (table === "settings") {
      if (route.request().method() === "PATCH")
        savedSettings = { ...savedSettings, ...route.request().postDataJSON() };
      data = [savedSettings];
    }
    if (table === "get_cash_control_status") {
      data = {
        enabled: savedSettings.cash_control_enabled,
        business_date: currentBusinessDate(),
        session: null,
      };
      if (cashOpen())
        data.session = {
          id: adminId,
          business_date: currentBusinessDate(),
          opening_amount: "50",
          status: "open",
          opened_by: adminId,
          opened_by_name: "QA",
          opened_at: new Date().toISOString(),
        };
      await route.fulfill({ json: data });
      return;
    }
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
    } else if (table === "search_sales_history" && sale) {
      data = { records: [sale], total_count: 1 };
    } else if (table === "sale_lines" && sale) {
      data = saleLines ?? [
        {
          name: inventory[0].name,
          sku: inventory[0].sku,
          item_id: inventory[0].id,
          quantity: 1,
          unit_price: 100,
        },
      ];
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
  const confirmation = page.getByText("Cambios confirmados.", { exact: true });
  await expect(name).toHaveValue(settings.business_name);
  await expect(name).toBeEnabled();
  await expect(confirmation).toHaveCount(0);
  await expect(submit).toBeDisabled();
  await name.fill("Cambio provisional");
  await expect(submit).toBeEnabled();
  await name.fill(settings.business_name);
  await expect(submit).toBeDisabled();
  await expect(confirmation).toHaveCount(0);
  await name.clear();
  await submit.click();
  await expect(page.getByText("Escribe el nombre del negocio.")).toBeVisible();
  expect(writes).toHaveLength(0);
  await name.fill("Grace Supply QA");
  await page.getByRole("tab", { name: "Impresión" }).click();
  await page.getByRole("tab", { name: "Negocio" }).click();
  await expect(name).toHaveValue("Grace Supply QA");
  await page.route(
    "**/rest/v1/rpc/save_sales_tax_v1",
    (route) =>
      route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ message: "Synthetic settings write failure" }),
      }),
    { times: 1 },
  );
  await submit.click();
  await expect(
    page.getByText("No se guardaron los cambios. Puedes corregirlos o volver a intentarlo."),
  ).toBeVisible();
  await expect(name).toHaveValue("Grace Supply QA");
  await expect(confirmation).toHaveCount(0);
  await expect(submit).toBeEnabled();
  expect(writes).toHaveLength(0);
  await submit.click();
  await expect(page.getByText("Ajustes del negocio guardados")).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0].business_name).toBe("Grace Supply QA");
  await expect(confirmation).toBeVisible();
  await expect(submit).toBeDisabled();
  await name.fill("Nueva edición");
  await expect(confirmation).toHaveCount(0);
  await expect(submit).toBeEnabled();
  await name.fill("Grace Supply QA");
  await expect(submit).toBeDisabled();
  await expect(confirmation).toHaveCount(0);
  await name.fill("Borrador sin guardar");
  await page.getByRole("button", { name: "Descartar cambios" }).click();
  await expect(name).toHaveValue("Grace Supply QA");
  await expect(confirmation).toHaveCount(0);
  expect(writes).toHaveLength(1);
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

async function expectCompleteInventoryPage(page, { full = true } = {}) {
  const table = page.locator(".inventory-table-wrap");
  const rows = table.locator(".inventory-product-row");
  await expect(rows.first()).toBeVisible();
  const pager = page.getByRole("navigation", { name: "Paginación del inventario" });
  await expect(pager).toBeInViewport({ ratio: 1 });
  await expect
    .poll(async () =>
      table.evaluate((wrap) => {
        const last = wrap
          .querySelector(".inventory-product-row:last-child")
          ?.getBoundingClientRect();
        const footer = wrap.nextElementSibling?.getBoundingClientRect();
        const module = wrap.parentElement?.getBoundingClientRect();
        if (!last || !footer || !module) return false;
        const bottom = wrap.getBoundingClientRect().bottom;
        const tableInset = bottom - last.bottom;
        const footerGap = footer.top - bottom;
        const remaining = module.bottom - footer.bottom;
        return {
          compactTable: tableInset >= 0 && tableInset <= 2,
          adjacentFooter: footerGap >= 0 && footerGap <= 12,
          fits: remaining >= 0,
          roomForAnotherRow: remaining >= last.height,
        };
      }),
    )
    .toMatchObject({
      compactTable: true,
      adjacentFooter: true,
      fits: true,
      ...(full ? { roomForAnotherRow: false } : {}),
    });
  return rows.count();
}

test("inventory recomputes complete rows without losing the active catalog position", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await signInSyntheticAdmin(page);
  await page.goto("/inventory");
  const compact = await expectCompleteInventoryPage(page);
  await page.getByRole("button", { name: "Página siguiente" }).click();
  const anchor = await page.locator(".inventory-product-row td:first-child").first().innerText();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const expanded = await expectCompleteInventoryPage(page);
  expect(expanded).toBeGreaterThan(compact);
  await expect(page.getByText(anchor, { exact: true })).toBeVisible();
  await page.locator(".inventory-table-wrap table").evaluate((table) => {
    table.style.zoom = "1.25";
  });
  const zoomed = await expectCompleteInventoryPage(page);
  expect(zoomed).toBeLessThan(expanded);
  await expect(page.getByText(anchor, { exact: true })).toBeVisible();
  await expectNoDocumentOverflow(page, 1920, 1080, "Inventario con zoom de contenido");
  await page.locator(".inventory-table-wrap table").evaluate((table) => {
    table.style.removeProperty("zoom");
  });
  await expect(page.locator(".inventory-product-row")).toHaveCount(expanded);
  await expectCompleteInventoryPage(page);
  const next = page.getByRole("button", { name: "Página siguiente" });
  for (let pageIndex = 1; pageIndex < Math.ceil(inventory.length / expanded); pageIndex += 1) {
    await next.click();
  }
  await expect(next).toBeDisabled();
  const lastPage = await expectCompleteInventoryPage(page, { full: false });
  expect(lastPage).toBe(inventory.length % expanded);
  expect(lastPage).toBeLessThan(expanded);
});
test("settings and reports fit the approved desktop viewports", async ({ page }) => {
  test.setTimeout(90_000);
  await signInSyntheticAdmin(page);
  const layouts = [];

  await page.goto("/settings");
  const businessName = page.getByRole("textbox", { name: "Nombre del negocio" });
  await businessName.fill("Grace QA — pendiente");
  await page.getByRole("tab", { name: "Impresión" }).click();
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
    for (const section of ["Negocio", "Ventas y caja", "Impresión", "Sistema"]) {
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
  }

  expect(layouts).toHaveLength(20);
});

test("inventory uses complete rows in all approved desktop viewports", async ({ page }) => {
  test.setTimeout(60_000);
  await signInSyntheticAdmin(page);
  await page.goto("/inventory");
  const inventoryLayouts = [];
  for (const viewport of [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ]) {
    await page.setViewportSize(viewport);
    await page.getByRole("textbox", { name: "Buscar en el catálogo" }).clear();
    await expect(page.getByRole("heading", { name: "Inventario de Productos" })).toBeVisible();
    const rowCount = await expectCompleteInventoryPage(page);
    const skus = page.locator(".inventory-product-row td:first-child");
    const firstPage = await skus.allTextContents();
    inventoryLayouts.push({
      module: "Inventario",
      rows: rowCount,
      ...(await expectNoDocumentOverflow(page, viewport.width, viewport.height, "Inventario")),
    });
    await page.screenshot({
      path: "test-results/no-scroll-inventory-" + viewport.width + "x" + viewport.height + ".png",
    });
    await page.getByRole("button", { name: "Página siguiente" }).click();
    await expect(skus.first()).not.toHaveText(firstPage[0]);
    await expect(page.locator(".inventory-pagination")).toContainText(
      "2 / " + Math.ceil(inventory.length / rowCount),
    );
    expect((await skus.allTextContents()).some((sku) => firstPage.includes(sku))).toBe(false);
    await page.getByRole("textbox", { name: "Buscar en el catálogo" }).fill("LAY-023");
    await expect(page.locator(".inventory-table-wrap tbody tr")).toHaveCount(1);
    await expect(page.locator(".inventory-pagination")).toContainText("1 / 1");
    await expect(page.getByText("Producto de prueba 23")).toBeVisible();
  }
  expect(inventoryLayouts.at(-1).rows).toBeGreaterThan(inventoryLayouts[0].rows);
  console.log("Inventario data-fit", JSON.stringify(inventoryLayouts));
});

test("sale receipts honor the browser format and allow a per-receipt override", async ({
  page,
}) => {
  await signInSyntheticAdmin(page, {
    sale: {
      id: "a2000000-0000-4000-8000-000000000501",
      receipt_no: "QA-REC-80",
      client_name_snapshot: "Consumidor final",
      piece_count: 1,
      subtotal: 100,
      tax: 0,
      total: 100,
      payment_type: "contado",
      created_at: new Date().toISOString(),
    },
  });
  await page.goto("/sales");
  await page.getByRole("button", { name: "Historial" }).click();
  const openReceipt = page.getByRole("button", { name: "Ver recibo QA-REC-80" });
  const dialog = page.getByRole("dialog");
  const paper = dialog.getByLabel("Papel");
  await openReceipt.click();
  await expect(paper.locator("option")).toHaveText(["80 mm automático", "80 × 210 mm", "A4"]);
  await expect(paper).toHaveValue("thermal");
  await expect(dialog.locator("tbody tr")).toHaveCount(1);
  await expect
    .poll(() =>
      dialog.locator(".receipt-preview").evaluate((el) => el.scrollHeight - el.clientHeight),
    )
    .toBe(0);
  await paper.selectOption("a4");
  await expect(paper).toHaveValue("a4");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await openReceipt.click();
  await expect(paper).toHaveValue("thermal");
  await dialog.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.evaluate(() => localStorage.setItem("grace_supply_receipt_paper", "thermal-210"));
  await openReceipt.click();
  await expect(paper).toHaveValue("thermal-210");
});

test("receipt preview fits narrow and desktop screens with actions outside the scroll area", async ({
  page,
}, testInfo) => {
  const lines = inventory.map(({ id, name }, index) => ({
    item_id: id,
    name: name + " NOMBREDEPRODUCTOSINALGUNESPACIO",
    sku: "SKU-SIN-ESPACIOS-" + "ABC123".repeat(8) + index,
    quantity: 25,
    unit_price: 1250500.25,
  }));
  const sale = {
    id: "a2000000-0000-4000-8000-000000000502",
    receipt_no: "QA-REC-PREVIEW",
    client_name_snapshot: "ClienteSinEspacios".repeat(5),
    piece_count: lines.length * 25,
    subtotal: 937875187.5,
    tax: 0,
    total: 937875187.5,
    payment_type: "contado",
    created_at: new Date().toISOString(),
  };
  await signInSyntheticAdmin(page, { sale, saleLines: lines });
  await page.goto("/sales");
  await page.getByRole("button", { name: "Historial" }).click();
  const open = page.getByRole("button", { name: "Ver recibo QA-REC-PREVIEW" });
  await open.click();
  const dialog = page.getByRole("dialog");
  const preview = dialog.locator(".receipt-preview");
  const close = dialog.getByRole("button", { name: "Cerrar", exact: true });
  await expect(preview.locator("tbody tr")).toHaveCount(lines.length);
  await expect(preview.getByRole("columnheader")).toHaveCount(4);
  await expect(preview.locator("tbody tr").last()).toContainText(lines.at(-1).sku);
  await expect(preview.locator("tbody tr").first().getByRole("cell").last()).toContainText(
    "31,262,506.25",
  );
  await expect(preview.locator(".receipt-total")).toContainText("937,875,187.50");
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 390, height: 844 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await expect
      .poll(() =>
        dialog.evaluate((modal) => {
          const body = modal.querySelector(".receipt-preview");
          const footer = modal.querySelector(".no-print:last-of-type");
          const bounds = modal.getBoundingClientRect();
          const controls = [...footer.querySelectorAll("select,button")];
          const footerBounds = footer.getBoundingClientRect();
          const paperLabel = footer.querySelector("label");
          const textNodes = body.querySelectorAll(
            "th, td, .receipt-parties > div, .receipt-totals > div",
          );
          const range = document.createRange();
          const bodyBounds = body.getBoundingClientRect();
          return {
            fitsViewport:
              bounds.left >= 0 &&
              bounds.right <= innerWidth &&
              bounds.top >= 0 &&
              bounds.bottom <= innerHeight,
            modalOverflow: modal.scrollWidth - modal.clientWidth,
            modalVerticalOverflow: modal.scrollHeight - modal.clientHeight,
            previewOverflow: body.scrollWidth - body.clientWidth,
            previewScrolls: body.scrollHeight > body.clientHeight,
            controlsAligned:
              paperLabel.textContent.trim().startsWith("Papel") &&
              Math.abs(paperLabel.getBoundingClientRect().left - footerBounds.left) < 1 &&
              Math.abs(controls.at(-1).getBoundingClientRect().right - footerBounds.right) < 1,
            desktopControlsInOneRow:
              innerWidth < 640 ||
              (controls.length === 3 &&
                controls.every((control, index) => {
                  const r = control.getBoundingClientRect();
                  return (
                    Math.abs(r.top - controls[0].getBoundingClientRect().top) < 1 &&
                    (index === 0 || r.left >= controls[index - 1].getBoundingClientRect().right)
                  );
                })),
            controlsFit: controls.every((control) => {
              const r = control.getBoundingClientRect();
              return (
                r.left >= bounds.left &&
                r.right <= bounds.right &&
                r.top >= bodyBounds.bottom &&
                r.bottom <= bounds.bottom
              );
            }),
            textFits: [...textNodes].every((cell) => {
              range.selectNodeContents(cell);
              return [...range.getClientRects()].every(
                (r) =>
                  r.left >= bodyBounds.left && r.right <= bodyBounds.left + body.clientWidth + 1,
              );
            }),
          };
        }),
      )
      .toEqual({
        fitsViewport: true,
        modalOverflow: 0,
        modalVerticalOverflow: 0,
        previewOverflow: 0,
        previewScrolls: true,
        controlsAligned: true,
        desktopControlsInOneRow: true,
        controlsFit: true,
        textFits: true,
      });
    await preview.evaluate((el) => {
      el.scrollTo({ top: el.scrollHeight, behavior: "instant" });
    });
    await expect(preview.locator(".receipt-total")).toBeInViewport();
    await expect(preview.locator(".receipt-thanks, .receipt-policy").last()).toBeInViewport({
      ratio: 1,
    });
    await expect(dialog.getByRole("button", { name: "Imprimir", exact: true })).toBeInViewport();
    await expect(close).toBeInViewport();
    await dialog.screenshot({ path: testInfo.outputPath("receipt-" + viewport.width + ".png") });
    await preview.evaluate((el) => {
      el.scrollTop = 0;
    });
  }
  await close.click();
  await expect(dialog).toHaveCount(0);
});

test("settings confirms cash changes and keeps printing preferences separate", async ({ page }) => {
  let open = false;
  await signInSyntheticAdmin(page, { cashOpen: () => open });
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Ventas y caja" }).click();
  const cash = page.getByRole("checkbox", { name: "Control de caja diaria" });
  await expect(cash).toBeEnabled();
  await cash.click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Cancelar" }).click();
  await expect(cash).not.toBeChecked();
  await cash.click();
  open = true;
  await page.getByRole("alertdialog").getByRole("button", { name: "Confirmar" }).click();
  await expect(cash).toBeChecked();
  await expect(cash).toBeDisabled();
  await expect(
    page.getByText("Cierra el turno abierto antes de desactivar el control."),
  ).toBeVisible();
  await page.getByRole("radio", { name: "Cliente registrado" }).check();
  await page.getByRole("button", { name: "Guardar preferencia" }).click();
  await expect(page.getByText("Preferencia guardada.", { exact: true })).toBeVisible();
  await page.getByRole("tab", { name: "Impresión" }).click();
  const paper = page.getByLabel("Formato de recibo");
  await expect(paper).toHaveValue("thermal");
  await expect(page.getByText("Ajustes confirmados.")).toHaveCount(0);
  await paper.selectOption("thermal-210");
  await page.getByRole("button", { name: "Guardar preferencia" }).click();
  await expect(page.getByText("Preferencia guardada en este navegador.")).toBeVisible();
  const printDraft = page.getByRole("button", { name: "Imprimir prueba", exact: true });
  await page.evaluate(() => {
    const append = document.body.append.bind(document.body);
    document.body.append = (...nodes) => {
      append(...nodes);
      for (const frame of nodes) {
        if (frame instanceof HTMLIFrameElement && frame.contentWindow) {
          frame.contentWindow.print = () => {
            window.printTest = frame.contentDocument.documentElement.outerHTML;
            frame.contentWindow.dispatchEvent(new Event("afterprint"));
          };
        }
      }
    };
  });
  await printDraft.first().click();
  await expect(page.getByRole("dialog")).toContainText("Recibo de prueba");
  await page.getByRole("dialog").getByRole("button", { name: "Imprimir", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.printTest)).toContain("size: 80mm 210mm");
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar", exact: true }).click();
  await printDraft.last().click();
  await expect(page.getByRole("dialog")).toContainText("Etiqueta de prueba");
  await page.getByRole("dialog").getByRole("button", { name: "Imprimir", exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.printTest)).toContain("size: 50mm 30mm");
  await page.getByRole("dialog").getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByLabel("Ancho (mm)").fill("65");
  await expect(page.getByText("Ajuste de etiqueta confirmado.")).toBeVisible();
  await page.getByRole("button", { name: "Restablecer tamaño" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Restablecer", exact: true })
    .click();
  await expect(page.getByLabel("Ancho (mm)")).toHaveValue("50");
  await expect(page.getByRole("switch", { name: "Mostrar precio en la etiqueta" })).toBeChecked();
  await page.getByRole("tab", { name: "Sistema" }).click();
  await expect(page.getByText("Información del sistema")).toBeVisible();
  await expect(page.getByText("Desarrollo", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Borrar caché local" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Borrar caché local" }).click();
  await expect(page.getByText(/Caché local del catálogo/)).toBeVisible();
  await page.reload();
  await page.getByRole("tab", { name: "Impresión" }).click();
  await expect(paper).toHaveValue("thermal-210");
  await page.goto("/sales");
  await expect(page.getByRole("combobox", { name: "Tipo de cliente" })).toHaveText(
    "Cliente registrado",
  );
});
