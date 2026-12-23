const methods = new Set(["efectivo", "tarjeta", "transferencia", "credito"]);
const amountPattern = /^(0|[1-9][0-9]{0,11})(?:\.([0-9]{1,2}))?$/;

/** Parse the exact decimal-string allocation contract returned by PostgreSQL. */
export function parseSalePaymentAllocations(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new TypeError("Invalid sale payment allocations");

  const seen = new Set();
  return value.map((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new TypeError("Invalid sale payment allocation");
    }
    if (
      Object.keys(entry).length !== 2 ||
      !Object.hasOwn(entry, "method") ||
      !Object.hasOwn(entry, "amount")
    ) {
      throw new TypeError("Invalid sale payment allocation");
    }
    const { method, amount } = entry;
    if (!methods.has(method) || seen.has(method) || typeof amount !== "string") {
      throw new TypeError("Invalid sale payment allocation");
    }
    const match = amountPattern.exec(amount);
    if (!match) throw new TypeError("Invalid sale payment amount");
    const cents = BigInt(match[1]) * 100n + BigInt((match[2] ?? "").padEnd(2, "0") || "0");
    if (cents <= 0n) throw new TypeError("Sale payment amount must be positive");
    seen.add(method);
    return { method, amount: `${match[1]}.${(match[2] ?? "").padEnd(2, "0")}` };
  });
}

export function salePaymentMethodLabel(method) {
  switch (method) {
    case "efectivo":
      return "Efectivo";
    case "tarjeta":
      return "Tarjeta";
    case "transferencia":
      return "Transferencia";
    case "credito":
      return "Crédito";
    default:
      return null;
  }
}
