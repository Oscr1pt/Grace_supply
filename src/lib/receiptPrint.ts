export type ReceiptPaper = "a4" | "thermal" | "thermal-210";

export async function printSaleReceipt(receipt: HTMLElement, paper: ReceiptPaper) {
  const thermal = paper !== "a4";
  const frame = document.createElement("iframe");
  frame.title = "Impresión de recibo";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    inset: "0 auto auto 0",
    width: thermal ? "80mm" : "210mm",
    height: paper === "thermal-210" ? "210mm" : "297mm",
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  document.body.append(frame);

  try {
    const doc = frame.contentDocument;
    const printWindow = frame.contentWindow;
    if (!doc || !printWindow) throw new Error("Could not open the receipt print document");

    doc.open();
    doc.write(
      '<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>',
    );
    doc.close();

    const content = doc.importNode(receipt, true);
    const style = doc.createElement("style");
    style.textContent = `
      *, *::before, *::after { box-sizing: border-box; }
      html, body { margin: 0; }
      #receipt-print {
        width: 100%; max-width: ${thermal ? 72 : 90}mm; margin: 0 auto;
        color: #111; font: ${thermal ? 9 : 10}pt/1.35 Arial, sans-serif;
        overflow-wrap: anywhere;
      }
      .receipt-heading { text-align: center; border-bottom: 1px solid #aaa; padding-bottom: 2mm; }
      .receipt-business { font-size: 15pt; font-weight: bold; }
      .receipt-void { border: 1px solid #aaa; padding: 1mm; margin-top: 2mm; }
      .receipt-parties { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 2mm; }
      .receipt-parties, .receipt-totals, .receipt-policy, .receipt-thanks { margin-top: 2.5mm; }
      .receipt-parties > :last-child { text-align: right; }
      .receipt-heading, .receipt-parties, .receipt-void, .receipt-totals, tr { break-inside: avoid; }
      table { width: 100%; table-layout: fixed; border-collapse: collapse; margin-top: 2.5mm; }
      thead { display: table-header-group; }
      th, td { text-align: right; vertical-align: top; padding: 1mm 0 1mm 0.75mm; border-bottom: 1px solid #bbb; }
      th:first-child, td:first-child { text-align: left; padding-left: 0; }
      th:nth-child(1) { width: 40%; }
      th:nth-child(2) { width: 12%; }
      th:nth-child(3), th:nth-child(4) { width: 24%; }
      ${
        thermal
          ? `
      th:nth-child(1) { width: 37%; }
      th:nth-child(2) { width: 13%; }
      th:nth-child(3), th:nth-child(4) { width: 25%; }
      th:not(:first-child), td:not(:first-child) { font-size: 8pt; }
      `
          : ""
      }
      .receipt-totals { margin-left: auto; width: 68%; }
      .receipt-totals > div { display: flex; justify-content: space-between; gap: 2mm; }
      .receipt-total { border-top: 1px solid #aaa; margin-top: 1mm; font-weight: bold; }
      .receipt-policy, .receipt-thanks { border-top: 1px solid #aaa; padding-top: 2mm; }
      .receipt-thanks, [data-testid="receipt-policy-thanks"], [data-testid="receipt-policy-title"] { text-align: center; }
      .receipt-policy p { margin: 0 0 1.25mm; break-inside: avoid; }
      [data-testid="receipt-policy-thanks"], [data-testid="receipt-policy-title"] {
        font-weight: bold; break-after: avoid;
      }
    `;
    doc.head.append(style);
    doc.body.append(content);

    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    let pageSize = "A4";
    if (paper === "thermal-210") {
      pageSize = "80mm 210mm";
    } else if (paper === "thermal") {
      // Cut short receipts to content. Longer ones flow across pages.
      const heightMm = Math.min(
        297,
        Math.ceil((content.getBoundingClientRect().height * 25.4) / 96) + 9,
      );
      pageSize = `80mm ${heightMm}mm`;
    }
    style.textContent += `@page { size: ${pageSize}; margin: ${thermal ? 4 : 12}mm; }`;
    printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    printWindow.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
