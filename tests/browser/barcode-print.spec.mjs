import { expect, test } from "@playwright/test";
import { inflateSync } from "node:zlib";

const cases = [
  [25, 12, 1, 22, "GS-101", true],
  [38, 19, 1.4, 32, "7501234567890", false],
  [50, 30, 2, 50, "SKU-50", true],
  [70, 40, 2.6, 65, "ABC-123456789-Z", false],
  [42.5, 23.5, 3, 120, "CUSTOM-200", true],
  [10, 8, 0.6, 15, "1234", false],
  [150, 100, 5, 120, "GS-900", true],
];

for (const [widthMm, heightMm, barWidth, barHeight, sku, showPrice] of cases) {
  test(`${widthMm} × ${heightMm} mm prints one isolated label`, async ({ page }, testInfo) => {
    await page.goto("/");
    await page.evaluate(async () => {
      const { printBarcodeLabel } = await import("/src/lib/barcodePrint.ts");
      window.printTestLabel = printBarcodeLabel;
      document.body.innerHTML = "<h1>Inventario de prueba</h1>";
    });
    await page.waitForFunction(() => typeof window.printTestLabel === "function");
    const layout = await page.evaluate(
      ({ widthMm, heightMm, barWidth, barHeight, sku, showPrice }) =>
        new Promise((resolve, reject) => {
          window.print = () => reject(new Error("Printed the inventory page"));
          const observer = new MutationObserver(() => {
            const frame = document.querySelector("iframe");
            if (!frame) return;
            observer.disconnect();
            frame.contentWindow.print = () => {
              const doc = frame.contentDocument;
              const svg = doc.querySelector("svg");
              resolve({
                html: doc.documentElement.outerHTML,
                text: doc.body.innerText,
                bars: svg.querySelectorAll("g rect").length,
                fits: [...doc.querySelector("main").children].every((child) => {
                  const box = child.getBoundingClientRect();
                  const label = doc.querySelector("main").getBoundingClientRect();
                  return (
                    box.width > 0 &&
                    box.height > 0 &&
                    box.left >= label.left &&
                    box.right <= label.right &&
                    box.top >= label.top &&
                    box.bottom <= label.bottom
                  );
                }),
                noScroll:
                  doc.documentElement.scrollWidth <= frame.clientWidth &&
                  doc.documentElement.scrollHeight <= frame.clientHeight,
              });
              frame.contentWindow.dispatchEvent(new Event("afterprint"));
            };
          });
          observer.observe(document.body, { childList: true });
          window
            .printTestLabel({
              widthMm,
              heightMm,
              barWidth,
              barHeight,
              sku,
              business: "Grace Supply",
              product: "Producto con nombre muy largo, edición especial de temporada",
              details: "Detalles del producto",
              price: showPrice ? "RD$ 1,250.00" : undefined,
            })
            .catch(reject);
        }),
      { widthMm, heightMm, barWidth, barHeight, sku, showPrice },
    );
    expect(layout.bars).toBeGreaterThan(10);
    expect(layout.fits).toBe(true);
    expect(layout.noScroll).toBe(true);
    expect(layout.text).toContain(sku);
    expect(layout.text).toContain("Producto con nombre");
    expect(layout.text.includes("Grace Supply")).toBe(heightMm >= 18);
    expect(layout.text.includes("Detalles del producto")).toBe(heightMm >= 18);
    expect(layout.text.includes("RD$")).toBe(showPrice);
    expect(layout.text).not.toContain("Inventario de prueba");
    await expect(page.locator("iframe")).toHaveCount(0);

    // Chromium's PDF API prints the top-level document. Print the exact
    // document captured from the iframe, with its own page size and CSS.
    await page.setContent("<!doctype html>" + layout.html);
    const pdf = await page.pdf({
      preferCSSPageSize: true,
      path: testInfo.outputPath("label.pdf"),
    });
    const source = pdf.toString("latin1");
    expect(source.match(/\/Type\s*\/Page\b/g)).toHaveLength(1);
    const paintedRectangles = [...source.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
      .map(([, bytes]) => {
        try {
          return inflateSync(Buffer.from(bytes, "latin1")).toString("latin1");
        } catch {
          return "";
        }
      })
      .join("\n")
      .match(/ re\r?\nf\b/g);
    // Chromium paints the SVG bars as filled vector rectangles in the PDF.
    expect(paintedRectangles?.length ?? 0).toBeGreaterThanOrEqual(layout.bars);
    const [, width, height] = source.match(/\/MediaBox\s*\[0 0 ([\d.]+) ([\d.]+)\]/);
    expect(Math.abs(Number(width) - (widthMm * 72) / 25.4)).toBeLessThan(1);
    expect(Math.abs(Number(height) - (heightMm * 72) / 25.4)).toBeLessThan(1);
    await page.emulateMedia({ media: "print" });
    await page.screenshot({
      path: testInfo.outputPath("label.png"),
      clip: {
        x: 0,
        y: 0,
        width: Math.ceil((widthMm * 96) / 25.4),
        height: Math.ceil((heightMm * 96) / 25.4),
      },
    });
  });
}
