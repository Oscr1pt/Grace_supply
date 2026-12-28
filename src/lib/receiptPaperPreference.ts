import type { ReceiptPaper } from "./receiptPrint";

export const receiptPaperOptions = [
  { value: "thermal", label: "Térmico · 80 mm (automático)" },
  { value: "thermal-210", label: "Térmico · 80 × 210 mm" },
  { value: "a4", label: "A4" },
] as const satisfies readonly { value: ReceiptPaper; label: string }[];

export function parseReceiptPaper(value: string | null): ReceiptPaper {
  return receiptPaperOptions.find((option) => option.value === value)?.value ?? "thermal";
}

const key = "grace_supply_receipt_paper";

export function readReceiptPaper(): ReceiptPaper {
  try {
    return typeof window === "undefined"
      ? "thermal"
      : parseReceiptPaper(window.localStorage.getItem(key));
  } catch {
    return "thermal";
  }
}

export function saveReceiptPaper(paper: ReceiptPaper): void {
  window.localStorage.setItem(key, paper);
}
