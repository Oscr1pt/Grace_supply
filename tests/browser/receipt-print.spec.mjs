import { expect, test } from "@playwright/test";
import { receiptPolicyCopy } from "../../src/lib/receiptPolicy.js";

for (const paper of ["a4", "thermal", "thermal-210"]) {
  for (const [count, credit, tax, policy] of [
    [1, false, false, false],
    [5, true, true, true],
    [50, false, true, true],
  ]) {
    test(`${paper}: ${count} productos`, async ({ page }, testInfo) => {
      await page.route("**/receipt-print-fixture", (route) =>
        route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><nav>Men\u00fa del sistema</nav><article id="receipt-print"></article><button>Cerrar</button>',
        }),
      );
      await page.goto("/receipt-print-fixture");
      await page.evaluate(async () => {
        const { printSaleReceipt } = await import("/src/lib/receiptPrint.ts");
        window.printSaleReceipt = printSaleReceipt;
      });
      const copy = await page.evaluate(
        ({ paper, count, credit, tax, policy, receiptPolicyCopy }) => {
          const receipt = document.querySelector("#receipt-print");
          receipt.innerHTML = `
            <div class="receipt-heading">
              <div class="receipt-business" style="font-family: Georgia, serif">Grace Supply</div>
              <div>Santo Domingo, República Dominicana</div><div>809-555-0100</div>
            </div>
            <div class="receipt-parties">
              <div>Cliente<br>María de los Ángeles Fernández</div>
              <div>Recibo<br>GS-000125<br>07/12/2026, 10:30 a. m.<br>${credit ? "Crédito" : "Contado"}</div>
            </div>
            <table><thead><tr><th>Pieza</th><th>Cant.</th><th>Precio</th><th>Total</th></tr></thead>
            <tbody>${Array.from(
              { length: count },
              (_, i) => `
              <tr><td>Producto ${i + 1} con nombre largo<br>SKU-MUESTRA-${i + 1}</td>
              <td>2</td><td>RD$1,250.00</td><td>RD$2,500.00</td></tr>`,
            ).join("")}</tbody></table>
            <div class="receipt-totals">
              <div><span>Subtotal</span><span>RD$2,500.00</span></div>
              <div><span>${tax ? "ITBIS (18%)" : "ITBIS desactivado"}</span><span>${tax ? "RD$450.00" : "RD$0.00"}</span></div>
              <div class="receipt-total"><span>Total</span><span>${tax ? "RD$2,950.00" : "RD$2,500.00"}</span></div>
            </div>
            ${
              policy
                ? `<section class="receipt-policy">
              <p data-testid="receipt-policy-thanks">${receiptPolicyCopy.thanks}</p>
              <p data-testid="receipt-policy-title">${receiptPolicyCopy.title}</p>
              ${receiptPolicyCopy.paragraphs.map((p) => `<p>${p}</p>`).join("")}
            </section>`
                : '<div class="receipt-thanks">Gracias por su compra en Grace Supply.</div>'
            }
          `;
          return new Promise((resolve, reject) => {
            window.print = () => reject(new Error("Se intentó imprimir la página principal"));
            const observer = new MutationObserver(() => {
              const frame = document.querySelector("iframe");
              if (!frame) return;
              observer.disconnect();
              frame.contentWindow.print = () => {
                const doc = frame.contentDocument;
                const printed = doc.querySelector("#receipt-print");
                const rect = printed.getBoundingClientRect();
                resolve({
                  html: doc.documentElement.outerHTML,
                  width: rect.width,
                  top: rect.top,
                  centered: Math.abs(rect.left + rect.right - frame.clientWidth) < 2,
                  overflow: printed.scrollWidth - printed.clientWidth,
                  sameText: printed.textContent === receipt.textContent,
                  rows: printed.querySelectorAll("tbody tr").length,
                  numbersFit: [
                    ...printed.querySelectorAll("th:not(:first-child), td:not(:first-child)"),
                  ].every((cell) => {
                    const range = doc.createRange();
                    range.selectNodeContents(cell);
                    return range.getClientRects().length === 1;
                  }),
                });
                frame.contentWindow.dispatchEvent(new Event("afterprint"));
              };
            });
            observer.observe(document.body, { childList: true });
            window.printSaleReceipt(receipt, paper).catch(reject);
          });
        },
        { paper, count, credit, tax, policy, receiptPolicyCopy },
      );
      expect(copy.sameText).toBe(true);
      expect(copy.rows).toBe(count);
      expect(copy.numbersFit).toBe(true);
      expect(copy.centered).toBe(true);
      expect(copy.top).toBeCloseTo(0, 1);
      expect(copy.overflow).toBeLessThanOrEqual(0);
      expect(Math.abs((copy.width * 25.4) / 96 - (paper === "a4" ? 90 : 72))).toBeLessThan(0.1);
      expect(copy.html).not.toContain("Menú del sistema");
      expect(copy.html).not.toContain("<button");
      await expect(page.locator("iframe")).toHaveCount(0);

      // Chromium prints the exact iframe document as the top-level page for PDF export.
      await page.setContent("<!doctype html>" + copy.html);
      await expect(page.locator("#receipt-print tbody tr")).toHaveCount(count);
      const pdf = await page.pdf({
        preferCSSPageSize: true,
        path: testInfo.outputPath("receipt.pdf"),
      });
      const source = pdf.toString("latin1");
      const pages = source.match(/\/Type\s*\/Page\b/g);
      if (count < 50) expect(pages).toHaveLength(1);
      else expect(pages.length).toBeGreaterThan(1);
      const boxes = [...source.matchAll(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/g)];
      expect(boxes).toHaveLength(pages.length);
      for (const [, width, height] of boxes) {
        const widthMm = (Number(width) * 25.4) / 72;
        const heightMm = (Number(height) * 25.4) / 72;
        expect(Math.abs(widthMm - (paper === "a4" ? 210 : 80))).toBeLessThan(0.5);
        if (paper === "a4") expect(Math.abs(heightMm - 297)).toBeLessThan(0.5);
        if (paper === "thermal-210") expect(Math.abs(heightMm - 210)).toBeLessThan(0.5);
        if (paper === "thermal" && count === 1) expect(heightMm).toBeLessThan(210);
      }
    });
  }
}
