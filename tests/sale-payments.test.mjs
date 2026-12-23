import test from "node:test";
import assert from "node:assert/strict";
import { parseSalePaymentAllocations, salePaymentMethodLabel } from "../src/lib/salePayments.js";

test("legacy sales without allocation evidence stay unclassified", () => {
  assert.deepEqual(parseSalePaymentAllocations(undefined), []);
  assert.deepEqual(parseSalePaymentAllocations(null), []);
  assert.deepEqual(parseSalePaymentAllocations([]), []);
});

test("allocation response preserves exact cents and known methods", () => {
  assert.deepEqual(
    parseSalePaymentAllocations([
      { method: "efectivo", amount: "10" },
      { method: "tarjeta", amount: "0.05" },
      { method: "credito", amount: "100.2" },
    ]),
    [
      { method: "efectivo", amount: "10.00" },
      { method: "tarjeta", amount: "0.05" },
      { method: "credito", amount: "100.20" },
    ],
  );
  assert.equal(salePaymentMethodLabel("transferencia"), "Transferencia");
});

test("malformed, duplicate, negative, zero, over-precision, or unsafe allocation data fails closed", () => {
  for (const value of [
    {},
    [{ method: "otro", amount: "10.00" }],
    [{ method: "efectivo", amount: 10 }],
    [{ method: "efectivo", amount: "0.00" }],
    [{ method: "efectivo", amount: "-1.00" }],
    [{ method: "efectivo", amount: "1.001" }],
    [{ method: "efectivo", amount: "1000000000000.00" }],
    [{ method: "efectivo", amount: "1.00", note: "unexpected" }],
    [
      { method: "efectivo", amount: "1.00" },
      { method: "efectivo", amount: "2.00" },
    ],
  ]) {
    assert.throws(() => parseSalePaymentAllocations(value));
  }
});
