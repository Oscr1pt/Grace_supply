import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateSalePaymentDraft,
  normalizeSalePaymentAllocations,
} from "../src/lib/salePaymentDraft.js";

test("normalizes only positive method allocations to exact cents", () => {
  assert.deepEqual(
    normalizeSalePaymentAllocations({ efectivo: "10.2", tarjeta: "0", credito: "5.00" }),
    [
      { method: "efectivo", amount: "10.20" },
      { method: "credito", amount: "5.00" },
    ],
  );
});

test("calculates a completed combined payment and change separately", () => {
  const draft = calculateSalePaymentDraft(
    "100.00",
    { efectivo: "40.00", tarjeta: "60.00" },
    "50.00",
  );
  assert.equal(draft.complete, true);
  assert.equal(draft.remaining, "0.00");
  assert.equal(draft.change, "10.00");
});

test("keeps an underpaid allocation pending", () => {
  const draft = calculateSalePaymentDraft("100.00", { efectivo: "40.00" }, "50.00");
  assert.equal(draft.complete, false);
  assert.equal(draft.remaining, "60.00");
  assert.equal(draft.change, "10.00");
});

test("does not complete an allocation when cash tendered is below cash assigned", () => {
  const draft = calculateSalePaymentDraft("100.00", { efectivo: "100.00" }, "90.00");
  assert.equal(draft.remaining, "0.00");
  assert.equal(draft.cashTenderSufficient, false);
  assert.equal(draft.complete, false);
});

test("does not treat tendered cash as a payment allocation", () => {
  const draft = calculateSalePaymentDraft("100.00", { efectivo: "100.00" }, "150.00");
  assert.deepEqual(draft.allocations, [{ method: "efectivo", amount: "100.00" }]);
  assert.equal(draft.change, "50.00");
});

test("rejects malformed money inputs by not normalizing them", () => {
  assert.deepEqual(normalizeSalePaymentAllocations({ efectivo: "1.234", tarjeta: "-2" }), []);
  assert.equal(calculateSalePaymentDraft("invalid", { efectivo: "1.00" }).complete, false);
});
