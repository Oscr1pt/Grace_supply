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
  brand: index === 1 || index >= 15 ? null : "Nóvar del Caribe",
  sku: `POS-${String(index + 1).padStart(3, "0")}`,
  quantity: 20,
  price: index === 17 ? 3610 : 125 + index,
  tax_classification: "exento",
}));

function base64Url(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

test("integrated POS keeps cart while switching tabs and fits supported desktop viewports", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const now = Math.floor(Date.now() / 1000);
  const token = `${base64Url({ alg: "HS256", typ: "JWT" })}.${base64Url({
    sub: adminId,
    aud: "authenticated",
    role: "authenticated",
    exp: now + 3600,
  })}.${base64Url({ synthetic: true })}`;
  const cashSession = {
    id: "cash-synthetic",
    business_date: "2026-12-23",
    status: "open",
    opening_amount: "0.00",
    opened_by: adminId,
    opened_by_name: "POS UI Admin",
    opened_at: "2026-12-23T12:00:00Z",
  };
  const counts = ["efectivo", "tarjeta", "transferencia", "otro", "cheque"].map((method) => ({
    method,
    expected_amount: method === "efectivo" ? "20.00" : "0.00",
    verified_amount: method === "efectivo" ? "20.00" : "0.00",
    difference: "0.00",
  }));
  const historyRequests = [];
  const closeRequests = [];
  const previousCashSessions = [];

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
        business_date: cashSession.business_date,
        session: cashSession,
      };
    if (table === "list_cash_session_responsibles") data = [{ id: adminId, name: "POS UI Admin" }];
    if (table === "list_cash_sessions") {
      const request = route.request().postDataJSON();
      historyRequests.push(request);
      data = {
        items: [cashSession, ...previousCashSessions].map((session) => ({
          ...session,
          counts: [],
          has_difference: false,
        })),
        page: request.p_page,
        page_size: 20,
        total_count: 21,
      };
    }
    if (table === "get_cash_session_close_preview")
      data = { session_id: cashSession.id, counts, credit_sales_total: "0.00" };
    if (table === "close_cash_session") {
      closeRequests.push(route.request().postDataJSON().p_request);
      cashSession.status = "closed";
      data = {
        session_id: cashSession.id,
        counts,
        credit_sales_total: "0.00",
        closed_by: adminId,
        closed_at: "2026-12-23T18:00:00Z",
      };
    }
    if (table === "open_cash_session") {
      const opening = route.request().postDataJSON().p_request;
      previousCashSessions.push({ ...cashSession });
      Object.assign(cashSession, {
        id: "cash-synthetic-next",
        status: "open",
        opened_at: "2026-12-23T18:05:00Z",
        opening_amount: opening.opening_amount,
      });
      data = {
        session_id: cashSession.id,
        business_date: cashSession.business_date,
        opening_amount: cashSession.opening_amount,
      };
    }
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
  await page.getByRole("link", { name: "Ventas", exact: true }).click();
  const sale = page.getByRole("region", { name: "Venta actual" });
  await expect(sale).toBeVisible({ timeout: 20_000 });
  await expect(sale.getByRole("heading", { name: "Venta actual" })).toHaveCount(0);
  await expect(sale.getByText("Selecciona producto para agregar")).toHaveCount(0);
  const scanner = sale.getByLabel("Escanear producto");
  await expect(scanner).toBeVisible();
  await expect(page.getByRole("button", { name: "Cuadrar caja" })).toBeVisible();
  const customerMode = sale.getByLabel("Tipo de cliente");
  await expect(customerMode).toHaveText("Cliente ocasional");
  await expect(sale.getByPlaceholder("Consumidor final")).toHaveValue("");
  await expect(sale.getByRole("button", { name: "Crédito", exact: true })).toBeDisabled();
  await scanner.fill("POS-018");
  await scanner.press("Enter");
  const cashReceived = sale.getByLabel("Efectivo entregado");
  await expect(cashReceived).toHaveValue("3610.00");
  await cashReceived.press("ControlOrMeta+a");
  await cashReceived.press("Backspace");
  await expect(cashReceived).toHaveValue("");
  await sale.getByRole("button", { name: "Confirmar venta" }).click();
  await expect(
    sale.getByRole("alert").filter({ hasText: /efectivo entregado debe cubrir/ }),
  ).not.toHaveCount(0);
  await cashReceived.pressSequentially("4000");
  await expect(cashReceived).toHaveValue("4000");
  await expect(sale.getByText(/Cambio:.*390\.00/)).toBeVisible();
  await sale.getByRole("button", { name: "Tarjeta", exact: true }).click();
  await sale.getByLabel("Efectivo asignado").fill("1000");
  await sale.getByLabel("Tarjeta asignado").fill("2610");
  await expect(cashReceived).toHaveValue("4000");
  await sale.getByRole("button", { name: "Cancelar" }).click();
  await expect(customerMode).toHaveText("Cliente ocasional");
  await scanner.fill("POS-018");
  await scanner.press("Enter");
  await sale.getByRole("button", { name: "Tarjeta", exact: true }).click();
  const cashMethod = sale.getByRole("button", { name: "Efectivo", exact: true });
  await cashMethod.click();
  await expect(cashReceived).toHaveCount(0);
  await cashMethod.click();
  await sale.getByLabel("Efectivo asignado").fill("1000");
  await sale.getByLabel("Tarjeta asignado").fill("2610");
  await expect(cashReceived).toHaveValue("1000");
  await cashReceived.clear();
  await sale.getByLabel("Efectivo asignado").fill("1100");
  await expect(cashReceived).toHaveValue("");
  await sale.getByRole("button", { name: "Cancelar" }).click();
  const catalogSearch = page.getByRole("textbox", {
    name: "Buscar productos por nombre, marca, SKU o identificador",
  });
  await expect(
    page.getByText("Busca por nombre, marca, SKU o identificador", { exact: true }),
  ).toBeVisible();
  const cards = page.locator(".pos-product-card");
  await expect(cards).toHaveCount(12);
  await expect(cards.nth(0).locator(".pos-product-brand")).toHaveText("Nóvar del Caribe");
  await expect(cards.nth(1).locator(".pos-product-brand")).toHaveCount(0);
  await expect(
    cards.nth(0).locator(".pos-product-name + .pos-product-brand + .pos-product-sku"),
  ).toHaveText("POS-001");
  const pagination = page.locator(".pos-catalog-pagination");
  await catalogSearch.fill("  VAR del ca  ");
  await expect(pagination).toContainText("14 productos");
  await expect(cards).toHaveCount(12);
  await expect(cards.getByText("POS-002", { exact: true })).toHaveCount(0);
  await pagination.getByRole("button", { name: "Siguiente" }).click();
  await expect(cards).toHaveCount(2);
  await expect(cards.first()).toContainText("POS-014");
  await catalogSearch.fill("POS-007");
  await expect(page.locator(".pos-product-card")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /Agregar Producto sintético 07/ })).toBeVisible();
  await catalogSearch.fill("sintetico 02");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("POS-002");
  await expect(cards.first().locator(".pos-product-brand")).toHaveCount(0);
  await catalogSearch.fill("000000000018");
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText("POS-018");
  await catalogSearch.clear();
  const tabs = page.getByRole("navigation", { name: "Vistas de ventas" });

  const viewports = [
    { width: 1280, height: 720 },
    { width: 1366, height: 768 },
    { width: 1440, height: 900 },
    { width: 1920, height: 1080 },
  ];
  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    await expect(pagination).toBeInViewport({ ratio: 1 });
    const layout = await cards.evaluateAll((items) => ({
      heights: [...new Set(items.map((item) => item.getBoundingClientRect().height))],
      pageOverflow: document.documentElement.scrollHeight > innerHeight + 1,
      catalogOverflowX: items[0].parentElement.scrollWidth > items[0].parentElement.clientWidth,
    }));
    expect(layout).toEqual({ heights: [104], pageOverflow: false, catalogOverflowX: false });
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
    await expect(page.getByRole("heading", { name: "Historial de cuadres" })).toBeVisible();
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

  for (const product of ["02", "03"]) {
    await page
      .getByRole("button", { name: new RegExp(`Agregar Producto sintético ${product}`) })
      .click();
  }
  await scanner.fill("POS-004");
  await scanner.press("Enter");
  const cart = sale.getByRole("region", { name: "Productos agregados" });
  await expect(cart.locator("tbody tr")).toHaveCount(4);
  await expect(page.getByLabel("Cantidad de Producto sintético 01")).toHaveValue("4");
  const layout = () =>
    sale.evaluate((panel) => {
      const body = panel.querySelector(".sale-entry-body");
      const cart = panel.querySelector(".sale-entry-products");
      const rect = (element) => element.getBoundingClientRect();
      const rows = [...cart.querySelectorAll("tbody tr")].map(rect);
      const totals = [...panel.querySelectorAll(".sale-totals > div")].map(rect);
      const buttons = [...panel.querySelectorAll(".sale-entry-actions button")].map(rect);
      const visible = (box) => box.top >= 0 && box.bottom <= window.innerHeight + 1;
      return {
        customerAboveScanner: [".sale-entry-fields", "#sale-client, #sale-walk-in-name"].every(
          (selector) =>
            rect(panel.querySelector(selector)).bottom <=
            rect(panel.querySelector("#sale-barcode")).top,
        ),
        visibleRows: rows.filter((box) => box.bottom <= rect(cart).bottom + 1).length,
        cartScroll: cart.scrollHeight > cart.clientHeight,
        bodyOverflow: body.scrollHeight - body.clientHeight,
        bodyHeight: body.clientHeight,
        blockHeights: [...body.children].map((element) => Math.round(rect(element).height)),
        horizontalOverflow: body.scrollWidth > body.clientWidth,
        pageOverflow: document.documentElement.scrollHeight > window.innerHeight + 1,
        footerVisible: buttons.length === 2 && buttons.every(visible) && totals.every(visible),
        totalsInline: totals.length === 3 && totals.every((box) => box.top === totals[0].top),
      };
    });
  for (const { width, height } of viewports) {
    await page.setViewportSize({ width, height });
    await expect.poll(layout, { message: `POS ${width}×${height}` }).toMatchObject({
      customerAboveScanner: true,
      visibleRows: 3,
      cartScroll: true,
      horizontalOverflow: false,
      pageOverflow: false,
      footerVisible: true,
      totalsInline: true,
    });
    const metrics = await layout();
    expect(metrics.bodyOverflow, JSON.stringify(metrics)).toBeLessThanOrEqual(1);
    await page.screenshot({ path: `test-results/integrated-pos-refined-${width}x${height}.png` });
  }

  await page.setViewportSize(viewports[0]);
  await customerMode.click();
  await page.getByRole("option", { name: "Cliente registrado" }).click();
  await sale.locator("#sale-client").click();
  await page.getByRole("option", { name: /Cliente sintético/ }).click();
  await expect(sale.locator("#sale-client")).toHaveText("Cliente sintético");
  await sale.getByRole("button", { name: "Tarjeta", exact: true }).click();
  await sale.getByRole("button", { name: "Transferencia", exact: true }).click();
  await sale.getByRole("button", { name: "Crédito", exact: true }).click();
  await expect(sale.getByLabel("Fecha de vencimiento (opcional)")).toBeAttached();
  expect((await layout()).bodyOverflow).toBeGreaterThan(0);
  expect((await layout()).footerVisible).toBe(true);
  await sale.getByLabel("Fecha de vencimiento (opcional)").scrollIntoViewIfNeeded();
  expect((await layout()).footerVisible).toBe(true);

  const header = page.locator(".pos-page-header");
  await expect(header.locator(".cash-open-status")).toHaveText("Caja abierta");
  await expect(header.getByRole("button")).toHaveText(["Cuadrar caja", "Movimiento", "Cuadres"]);
  await tabs.getByRole("button", { name: "Cuadres" }).click();
  const history = page.locator(".pos-cash-workspace");
  await expect(history.getByRole("row", { name: /Abierta.*Pendiente/ })).toBeVisible();
  await history.getByRole("combobox").first().click();
  await page.getByRole("option", { name: "Últimos 7 días" }).click();
  await history.getByRole("button", { name: "Siguiente" }).click();
  await expect(history.getByText(/Página 2 de 2/)).toBeVisible();

  await header.getByRole("button", { name: "Cuadrar caja" }).click();
  const closeDialog = page.getByRole("dialog", { name: /Cuadre y cierre/ });
  const cash = closeDialog.getByLabel("Importe verificado efectivo");
  const confirmClose = closeDialog.getByRole("button", { name: "Confirmar cierre" });
  for (const { method } of counts.filter((count) => count.method !== "efectivo")) {
    await closeDialog.getByLabel(`Importe verificado ${method}`).fill("0");
  }
  await cash.fill("20.00");
  await expect(confirmClose).toBeEnabled();
  await cash.press("ControlOrMeta+a");
  await cash.press("Backspace");
  await expect(cash).toHaveValue("");
  await expect(confirmClose).toBeDisabled();
  await cash.fill("20.001");
  await expect(confirmClose).toBeDisabled();
  await cash.fill("20.00");
  await confirmClose.click();
  await expect(closeDialog).toHaveCount(0);
  expect(closeRequests).toHaveLength(1);
  expect(closeRequests[0].counts[0]).toEqual({ method: "efectivo", verified_amount: "20.00" });

  await expect(history.getByRole("row", { name: /Cerrada.*Sin diferencias/ })).toBeVisible();
  await expect(history.getByText(/Página 2 de 2/)).toBeVisible();
  await expect(history.getByRole("combobox").first()).toHaveText("Últimos 7 días");
  expect(historyRequests.at(-1)).toMatchObject({ p_page: 2, p_from: expect.any(String) });
  await expect(header.getByText(/Jornada cerrada/)).toBeVisible();
  await expect(header.getByRole("button", { name: "Cuadrar caja" })).toHaveCount(0);
  await expect(header.getByRole("button", { name: "Movimiento" })).toHaveCount(0);
  await header.getByRole("button", { name: "Cuadres", exact: true }).click();
  const historyDialog = page.getByRole("dialog", { name: "Historial de cuadres" });
  await expect(historyDialog.getByRole("row", { name: /Cerrada.*Sin diferencias/ })).toBeVisible();
  await expect(historyDialog.getByText(/Página 2 de 2/)).toBeVisible();
  await expect(historyDialog.getByRole("combobox").first()).toHaveText("Últimos 7 días");
  await page.keyboard.press("Escape");
  await header.getByRole("button", { name: "Abrir caja" }).click();
  await page.getByLabel("Fondo inicial en efectivo").fill("75.00");
  await page.getByRole("button", { name: "Abrir jornada" }).click();
  await expect(header.locator(".cash-open-status")).toHaveText("Caja abierta");
  await expect(history.getByRole("row", { name: /Abierta.*Pendiente/ })).toBeVisible();
  await expect(history.getByRole("row", { name: /Cerrada.*Sin diferencias/ })).toBeVisible();
});
