const METHODS = ["efectivo", "tarjeta", "transferencia", "credito"];

function toCents(value) {
  const text = typeof value === "number" ? value.toFixed(2) : String(value ?? "").trim();
  if (!/^(?:0|[1-9]\d{0,11})(?:\.\d{1,2})?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

function moneyFromCents(cents) {
  return `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, "0")}`;
}

export function normalizeSalePaymentAllocations(amounts) {
  return METHODS.flatMap((method) => {
    const cents = toCents(amounts?.[method]);
    return cents !== null && cents > 0 ? [{ method, amount: moneyFromCents(cents) }] : [];
  });
}

export function calculateSalePaymentDraft(total, amounts, cashReceived = "") {
  const totalCents = toCents(total);
  const allocations = normalizeSalePaymentAllocations(amounts);
  const allocationCents = allocations.reduce(
    (sum, allocation) => sum + toCents(allocation.amount),
    0,
  );
  const cashCents = allocations
    .filter((allocation) => allocation.method === "efectivo")
    .reduce((sum, allocation) => sum + toCents(allocation.amount), 0);
  const receivedCents = toCents(cashReceived);
  const valid = totalCents !== null && allocations.length > 0;
  const remainingCents = totalCents === null ? null : totalCents - allocationCents;
  const changeCents = receivedCents === null ? null : Math.max(0, receivedCents - cashCents);
  const cashTenderSufficient =
    cashCents === 0 || (receivedCents !== null && receivedCents >= cashCents);

  return {
    allocations,
    valid,
    complete: valid && remainingCents === 0 && cashTenderSufficient,
    remaining: remainingCents === null ? null : moneyFromCents(remainingCents),
    change: changeCents === null ? null : moneyFromCents(changeCents),
    cashAllocation: moneyFromCents(cashCents),
    cashTenderSufficient,
  };
}
