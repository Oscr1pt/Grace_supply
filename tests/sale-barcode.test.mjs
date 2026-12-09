import assert from "node:assert/strict";
import { test } from "node:test";
import { addSaleUnit, findScannedProduct } from "../src/lib/saleBarcode.ts";

const item = { id: "a", sku: "001-A", name: "Producto", price: 100, quantity: 3 };

test("scanner lookup preserves case, zeroes, and the complete SKU", () => {
  assert.equal(findScannedProduct([item], "001-A").item, item);
  for (const code of ["1-A", "001-a", "001", "001-A "]) {
    assert.equal(findScannedProduct([item], code).item, undefined);
  }
  assert.deepEqual(findScannedProduct([item, { ...item, id: "b" }], item.sku), {
    item: undefined,
    ambiguous: true,
  });
});

test("each add uses exactly one unit and preserves the existing price snapshot", () => {
  let lines = [];
  for (let i = 0; i < 3; i++) {
    lines = addSaleUnit(lines, { ...item, price: i ? 300 : 100 }).lines;
  }
  assert.equal(lines.length, 1);
  assert.equal(lines[0].quantity, 3);
  assert.equal(lines[0].unitPrice, 100);
  assert.match(addSaleUnit(lines, item).error, /supera/);
  assert.match(addSaleUnit([], { ...item, quantity: 0 }).error, /no tiene existencia/);
});
