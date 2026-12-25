import type { ReceiptPaper } from "./receiptPrint";

const key = "grace_supply_receipt_paper";

export function readReceiptPaper(): ReceiptPaper {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(key) === "a4"
      ? "a4"
      : "thermal";
  } catch {
    return "thermal";
  }
}

export function saveReceiptPaper(paper: ReceiptPaper): void {
  window.localStorage.setItem(key, paper);
}
