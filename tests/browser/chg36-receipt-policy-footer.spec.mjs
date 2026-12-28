import { expect, test } from "@playwright/test";
import { createClient } from "@supabase/supabase-js";

const enabled = process.env.CHG36_DISPOSABLE_TESTS === "1";
const url = process.env.LOCAL_SUPABASE_URL;
const anonKey = process.env.LOCAL_SUPABASE_ANON_KEY;
const serviceKey = process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY;
const container = process.env.LOCAL_SUPABASE_CONTAINER;
const effectiveAt = process.env.VITE_RECEIPT_POLICY_EFFECTIVE_AT;
const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 10);
const salesUser = {
  username: `chg36-admin-${suffix}`,
  email: `chg36-admin-${suffix}@example.test`,
  password: `Receipt-${crypto.randomUUID()}-9c!`,
};
const clientName = `CHG36 cliente sintético ${suffix}`;
const sku = `CHG36-${suffix}`;
const receiptNos = [
  `CHG36-PRE-${suffix}`,
  `CHG36-POST-${suffix}`,
  `CHG36-CREDIT-${suffix}`,
  `CHG36-VOID-${suffix}`,
];
let service;
let adminId;
let clientId;
let itemId;
let saleIds = [];

test.describe.serial("CHG-36 receipt policy footer", () => {
  test.skip(!enabled, "Receipt policy browser tests require a disposable local Supabase stack.");

  test.beforeAll(async () => {
    if (!url || !anonKey || !serviceKey || !container || !effectiveAt) {
      throw new Error("CHG-36 requires explicit local Supabase metadata and policy cutoff.");
    }
    const target = new URL(url);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(target.hostname)) {
      throw new Error("CHG-36 refuses non-loopback Supabase URLs.");
    }
    if (!/^supabase_db_(?:chg36[a-z0-9]+|gracechg39[a-z0-9]+)$/.test(container)) {
      throw new Error("CHG-36 refuses a database not dedicated to this disposable test.");
    }
    if (
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(effectiveAt) ||
      !Number.isFinite(Date.parse(effectiveAt))
    ) {
      throw new Error("CHG-36 requires a valid release cutoff timestamp.");
    }

    service = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const user = await service.auth.admin.createUser({
      email: salesUser.email,
      password: salesUser.password,
      email_confirm: true,
    });
    if (user.error) throw user.error;
    adminId = user.data.user.id;
    const profile = await service.from("user_profiles").insert({
      auth_user_id: adminId,
      username: salesUser.username,
      name: "Synthetic CHG-36 sales employee",
      role: "employee",
      permissions: ["dashboard", "sales", "clients", "settings"],
      active: true,
    });
    if (profile.error) throw profile.error;

    const client = await service
      .from("clients")
      .insert({ name: clientName, status: "activo" })
      .select("id")
      .single();
    if (client.error) throw client.error;
    clientId = client.data.id;

    const item = await service
      .from("inventory")
      .insert({
        kind: "product",
        sku,
        name: `CHG36 artículo ${suffix}`,
        category: "otro",
        cost_price: 10,
        price: 20,
        quantity: 0,
        is_active: true,
      })
      .select("id")
      .single();
    if (item.error) throw item.error;
    itemId = item.data.id;

    const cutoff = Date.parse(effectiveAt);
    const createdAt = [cutoff - 1, cutoff, cutoff + 1, cutoff + 2].map((instant) =>
      new Date(instant).toISOString(),
    );
    const sales = await service
      .from("sales")
      .insert([
        {
          receipt_no: receiptNos[0],
          client_id: clientId,
          subtotal: 20,
          tax_rate: 0,
          tax: 0,
          total: 20,
          payment_type: "contado",
          created_at: createdAt[0],
        },
        {
          receipt_no: receiptNos[1],
          client_id: clientId,
          subtotal: 54.5,
          tax_rate: 0,
          tax: 0,
          total: 54.5,
          payment_type: "contado",
          created_at: createdAt[1],
        },
        {
          receipt_no: receiptNos[2],
          client_id: clientId,
          subtotal: 20,
          tax_rate: 0,
          tax: 0,
          total: 20,
          payment_type: "credito",
          created_at: createdAt[2],
        },
        {
          receipt_no: receiptNos[3],
          client_id: clientId,
          subtotal: 20,
          tax_rate: 0,
          tax: 0,
          total: 20,
          payment_type: "contado",
          created_at: createdAt[3],
          voided_at: createdAt[3],
          voided_by: adminId,
          void_reason: "Prueba local CHG-36",
        },
      ])
      .select("id,receipt_no");
    if (sales.error) throw sales.error;
    saleIds = sales.data.map((sale) => sale.id);
    const lines = await service.from("sale_lines").insert(
      sales.data.map((sale) => ({
        sale_id: sale.id,
        item_id: itemId,
        sku,
        name: `CHG36 snapshot ${suffix}`,
        unit_price: sale.receipt_no === receiptNos[1] ? 27.25 : 20,
        quantity: sale.receipt_no === receiptNos[1] ? 2 : 1,
      })),
    );
    if (lines.error) throw lines.error;
  });

  test.afterAll(async () => {
    if (service && saleIds.length) {
      await service.from("sale_lines").delete().in("sale_id", saleIds);
      await service.from("sales").delete().in("id", saleIds);
    }
    if (service && itemId) await service.from("inventory").delete().eq("id", itemId);
    if (service && clientId) await service.from("clients").delete().eq("id", clientId);
    if (service && adminId) {
      await service.from("user_profiles").delete().eq("auth_user_id", adminId);
      await service.auth.admin.deleteUser(adminId);
    }
  });

  async function login(page) {
    await page.goto("/login");
    const submit = page.getByRole("button", { name: "Entrar al sistema" });
    await expect(submit).toBeEnabled({ timeout: 20_000 });
    const usernameInput = page.getByLabel("Usuario");
    const passwordInput = page.getByLabel("Contraseña", { exact: true });
    await usernameInput.fill(salesUser.username);
    await passwordInput.fill(salesUser.password);
    await expect(usernameInput).toHaveValue(salesUser.username);
    await expect(passwordInput).toHaveValue(salesUser.password);
    const loginResponse = page.waitForResponse(
      (response) => new URL(response.url()).pathname.endsWith("/functions/v1/username-login"),
      { timeout: 15_000 },
    );
    await submit.click();
    const response = await loginResponse;
    if (!response.ok()) {
      throw new Error(`CHG-36 synthetic username-login returned HTTP ${response.status()}.`);
    }
    const logout = page.getByRole("button", { name: "Cerrar sesión" });
    await expect(logout).toBeVisible({ timeout: 15_000 });
  }

  async function openReceipt(page, receiptNo) {
    const historyResponse = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname.endsWith("/rpc/search_sales_history") &&
        (response.request().postData() ?? "").includes(receiptNo),
      { timeout: 20_000 },
    );
    await page.getByLabel("Buscar").fill(receiptNo);
    const response = await historyResponse;
    const payload = await response.json();
    expect(response.ok(), `Sales history returned HTTP ${response.status()}.`).toBe(true);
    expect(JSON.stringify(payload)).toContain(receiptNo);
    await expect(page.getByRole("button", { name: `Ver recibo ${receiptNo}` })).toBeVisible();
    await page.getByRole("button", { name: `Ver recibo ${receiptNo}` }).click();
    return page.getByRole("dialog");
  }

  test("applies the policy cutoff to historic, current, voided, and printed receipts", async ({
    page,
  }) => {
    await login(page);
    await page.goto("/sales");

    const currentReceipt = await openReceipt(page, receiptNos[1]);
    const printReceipt = currentReceipt.locator("#receipt-print");
    await expect(printReceipt).not.toContainText("RECIBO INTERNO — NO ES COMPROBANTE FISCAL");
    await expect(printReceipt).toContainText(receiptNos[1]);
    await expect(printReceipt.getByTestId("receipt-policy")).toBeVisible();
    await expect(printReceipt.getByTestId("receipt-policy-thanks")).toHaveText(
      "¡GRACIAS POR SU COMPRA!",
    );
    await expect(printReceipt.getByTestId("receipt-policy-title")).toHaveText(
      "POLÍTICA DE CAMBIOS Y DEVOLUCIONES",
    );
    await expect(printReceipt.getByTestId("receipt-policy-paragraph")).toHaveText([
      "No realizamos devoluciones de dinero por cambios de opinión.",
      "Los cambios por otros productos pueden solicitarse dentro de los 15 días posteriores a la compra, presentando el recibo y el producto en buen estado.",
      "Verifique sus productos antes de retirarse del establecimiento.",
      "Esta política no limita las garantías ni los derechos del consumidor establecidos por la ley.",
    ]);
    await expect(printReceipt).toContainText("RD$27.25");
    await expect(printReceipt).toContainText("RD$54.50");
    await expect(printReceipt.locator("tbody td").nth(1)).toHaveText("2");
    await expect(printReceipt).toContainText(clientName);
    await expect(printReceipt).toContainText(`CHG36 snapshot ${suffix}`);
    const contentOrder = await printReceipt.evaluate((receipt) => {
      const totalRow = [...receipt.querySelectorAll("div")].find(
        (element) => element.firstElementChild?.textContent?.trim() === "Total",
      );
      const policy = receipt.querySelector("[data-testid='receipt-policy']");
      return Boolean(
        totalRow &&
        policy &&
        totalRow.compareDocumentPosition(policy) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
    });
    expect(contentOrder).toBe(true);

    const readOriginalSale = async () => {
      const sale = await service
        .from("sales")
        .select("id,receipt_no,client_id,created_at,payment_type,subtotal,tax_rate,tax,total")
        .eq("receipt_no", receiptNos[1])
        .single();
      if (sale.error) throw sale.error;
      const lines = await service
        .from("sale_lines")
        .select("item_id,sku,name,quantity,unit_price")
        .eq("sale_id", sale.data.id)
        .order("item_id");
      if (lines.error) throw lines.error;
      return { sale: sale.data, lines: lines.data };
    };
    const originalSale = await readOriginalSale();
    const previewMarkup = await printReceipt.innerHTML();
    await page.evaluate(() => {
      window.__receiptPrint = null;
      new MutationObserver(() => {
        const frame = [...document.querySelectorAll("iframe")].find((iframe) =>
          iframe.contentDocument?.querySelector("#receipt-print"),
        );
        if (!frame) return;
        frame.contentWindow.print = () => {
          window.__receiptPrint = {
            html: frame.contentDocument.documentElement.outerHTML,
            content: frame.contentDocument.querySelector("#receipt-print").innerHTML,
          };
          frame.contentWindow.dispatchEvent(new Event("afterprint"));
        };
      }).observe(document.body, { childList: true });
    });
    for (const [paper, size] of [
      ["a4", "A4"],
      ["thermal", "80mm"],
    ]) {
      await page.evaluate(() => {
        window.__receiptPrint = null;
      });
      await currentReceipt.getByLabel("Papel").selectOption(paper);
      await currentReceipt.getByRole("button", { name: "Imprimir", exact: true }).click();
      await expect
        .poll(() => page.evaluate(() => window.__receiptPrint?.html))
        .toContain("size: " + size);
      const { html: printHtml, content } = await page.evaluate(() => window.__receiptPrint);
      expect(content).toBe(previewMarkup);
      expect(printHtml).toContain(originalSale.sale.receipt_no);
      expect(printHtml).toContain(originalSale.lines[0].sku);
      expect(printHtml).toContain("RD$27.25");
      expect(printHtml).toContain("RD$54.50");
      expect(printHtml).toContain("POLÍTICA DE CAMBIOS Y DEVOLUCIONES");
      expect(printHtml).toContain(clientName);
      expect(printHtml).not.toContain("<button");
    }
    expect(await readOriginalSale()).toEqual(originalSale);
    await currentReceipt.getByRole("button", { name: "Cerrar", exact: true }).click();

    const historicReceipt = await openReceipt(page, receiptNos[0]);
    await expect(historicReceipt.locator("#receipt-print")).not.toContainText(
      "POLÍTICA DE CAMBIOS Y DEVOLUCIONES",
    );
    await expect(historicReceipt.locator("#receipt-print")).not.toContainText(
      "RECIBO INTERNO — NO ES COMPROBANTE FISCAL",
    );
    await expect(historicReceipt.locator("#receipt-print")).toContainText("RD$20.00");
    await expect(historicReceipt.locator("#receipt-print")).toContainText(
      "Gracias por su compra en",
    );
    await historicReceipt.getByRole("button", { name: "Cerrar", exact: true }).click();

    const creditReceipt = await openReceipt(page, receiptNos[2]);
    await expect(creditReceipt.locator("#receipt-print")).not.toContainText(
      "RECIBO INTERNO — NO ES COMPROBANTE FISCAL",
    );
    await expect(creditReceipt.locator("#receipt-print")).toContainText("Cr\u00E9dito");
    await expect(
      creditReceipt.locator("#receipt-print").getByTestId("receipt-policy"),
    ).toBeVisible();
    await creditReceipt.getByRole("button", { name: "Cerrar", exact: true }).click();

    const voidedReceipt = await openReceipt(page, receiptNos[3]);
    await expect(voidedReceipt).toContainText("VENTA ANULADA");
    await expect(voidedReceipt).toContainText("Prueba local CHG-36");
    await expect(voidedReceipt.locator("#receipt-print")).not.toContainText(
      "RECIBO INTERNO — NO ES COMPROBANTE FISCAL",
    );
    await expect(
      voidedReceipt.locator("#receipt-print").getByTestId("receipt-policy"),
    ).toBeVisible();
    await expect(voidedReceipt.locator("#receipt-print").getByTestId("receipt-policy")).toHaveCount(
      1,
    );
    await page.emulateMedia({ media: "print" });
    await expect(voidedReceipt.locator("#receipt-print")).not.toContainText(
      "RECIBO INTERNO — NO ES COMPROBANTE FISCAL",
    );
    await expect(
      voidedReceipt.locator("#receipt-print").getByTestId("receipt-policy"),
    ).toBeVisible();
    await expect(voidedReceipt.locator("#receipt-print")).toContainText("RD$20.00");
    await page.emulateMedia({ media: "screen" });
    await voidedReceipt.getByRole("button", { name: "Cerrar", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});
