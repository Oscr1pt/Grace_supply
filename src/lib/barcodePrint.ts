import JsBarcode from "jsbarcode";

type PrintableLabel = {
  widthMm: number;
  heightMm: number;
  barWidth: number;
  barHeight: number;
  sku: string;
  business: string;
  product: string;
  details?: string;
  price?: string;
};

export async function printBarcodeLabel(label: PrintableLabel) {
  const { widthMm, heightMm, barWidth, barHeight, sku } = label;
  if (
    ![widthMm, heightMm, barWidth, barHeight].every(Number.isFinite) ||
    widthMm < 10 ||
    widthMm > 150 ||
    heightMm < 8 ||
    heightMm > 100 ||
    barWidth < 0.6 ||
    barWidth > 5 ||
    barHeight < 15 ||
    barHeight > 120 ||
    !sku.trim()
  ) {
    throw new Error("Invalid barcode label settings");
  }

  const compact = heightMm < 18;
  const frame = document.createElement("iframe");
  frame.title = "Impresión de etiqueta";
  frame.setAttribute("aria-hidden", "true");
  frame.tabIndex = -1;
  Object.assign(frame.style, {
    position: "fixed",
    top: "0",
    left: "0",
    width: `${Math.ceil((widthMm * 96) / 25.4)}px`,
    height: `${Math.ceil((heightMm * 96) / 25.4)}px`,
    border: "0",
    opacity: "0",
    pointerEvents: "none",
  });
  document.body.append(frame);

  try {
    const printWindow = frame.contentWindow;
    const doc = frame.contentDocument;
    if (!doc || !printWindow) throw new Error("Could not open the barcode print document");

    doc.open();
    doc.write(
      '<!doctype html><html lang="es"><head><meta charset="utf-8"></head><body></body></html>',
    );
    doc.close();

    const style = doc.createElement("style");
    style.textContent = `
      @page { size: ${widthMm}mm ${heightMm}mm; margin: 0; }
      html, body { margin: 0; overflow: hidden; }
      main {
        box-sizing: border-box;
        width: ${widthMm - 0.25}mm;
        height: ${heightMm - 0.25}mm;
        padding: ${compact ? 0.5 : 1}mm;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: ${compact ? 0 : 0.15}mm;
        break-inside: avoid;
        font: ${compact ? 5 : 7}pt/1.1 Arial, sans-serif;
        color: black;
      }
      main > div {
        flex: none;
        max-width: 100%;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .product { font-weight: bold; }
      ${
        heightMm >= 23
          ? `
      .product {
        display: -webkit-box;
        -webkit-box-orient: vertical;
        -webkit-line-clamp: 2;
        white-space: normal;
        overflow-wrap: anywhere;
        text-align: center;
      }`
          : ""
      }
      svg { display: block; max-width: 100%; min-height: 0; flex: 0 1 auto; }
    `;
    doc.head.append(style);

    const content = doc.createElement("main");
    const addText = (value?: string, className?: string) => {
      if (!value) return;
      const row = doc.createElement("div");
      if (className) row.className = className;
      row.textContent = value;
      content.append(row);
    };
    if (!compact) addText(label.business);
    addText(label.product, "product");
    if (!compact) addText(label.details);

    const svg = doc.createElementNS("http://www.w3.org/2000/svg", "svg");
    // Render synchronously in the print document. Preserve quiet zones when
    // fitting the bars, and size the human-readable SKU independently.
    JsBarcode(svg, sku, {
      format: "CODE128",
      width: barWidth,
      height: barHeight,
      displayValue: false,
      margin: 0,
      marginLeft: 10 * barWidth,
      marginRight: 10 * barWidth,
    });
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("aria-label", sku);
    content.append(svg);
    addText(sku);
    addText(label.price);
    doc.body.append(content);

    await new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));
    if (svg.getBoundingClientRect().height <= 0) throw new Error("Barcode did not fit");
    printWindow.addEventListener("afterprint", () => frame.remove(), { once: true });
    printWindow.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
