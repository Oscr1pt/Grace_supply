import test from "node:test";
import assert from "node:assert/strict";
import {
  clearPendingCreditPayment,
  formatMoneyFromCents,
  localDateInDominicanRepublic,
  matchesLegacySupplierName,
  parseMoneyToCents,
  persistPendingCreditPayment,
  readPendingCreditPayment,
  summarizeCredits,
  validatePartyForm,
} from "../src/lib/creditWorkflows.js";
import {
  findClientDocumentDuplicate,
  findClientNameContactMatches,
  isValidCedula,
  isValidRnc,
  normalizeClientDocument,
  validateClientForm,
} from "../src/lib/clientIdentity.js";
import { pickClientMutationFields } from "../src/lib/clientPayload.js";

class MemoryStorage {
  values = new Map();
  getItem(key) {
    return this.values.get(key) ?? null;
  }
  setItem(key, value) {
    this.values.set(key, value);
  }
  removeItem(key) {
    this.values.delete(key);
  }
}

test("client identity validation normalizes Dominican documents without claiming official verification", () => {
  assert.equal(normalizeClientDocument("001-1234567-8"), "00112345678");
  assert.equal(normalizeClientDocument("1-01-12345-6"), "101123456");
  assert.equal(isValidCedula("001-1234567-3"), true);
  assert.equal(isValidCedula("001-1234567-4"), false);
  assert.equal(isValidRnc("1-01-12345-1"), true);
  assert.equal(isValidRnc("1-01-12345-2"), false);
  const enteredCedula = "40219994058";
  const firstTenDigits = enteredCedula.slice(0, 10);
  const weightedSum = [...firstTenDigits].reduce((sum, digit, index) => {
    const product = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return sum + (product > 9 ? product - 9 : product);
  }, 0);
  assert.equal(weightedSum, 44);
  assert.equal((10 - (weightedSum % 10)) % 10, 6);
  assert.equal(isValidCedula(enteredCedula), false);
  assert.deepEqual(
    validateClientForm({ name: "Cliente", email: "", phone: "", rnc: "texto libre" }),
    {
      rnc: "Escribe una cédula de 11 dígitos o un RNC de 9 dígitos válido; no verifica identidad oficial.",
    },
  );
  assert.deepEqual(validateClientForm({ name: "Nuevo", email: "", phone: "", rnc: "" }), {});
});

test("client duplicate detection excludes the edited row and distinguishes homonyms", () => {
  const clients = [
    {
      id: "one",
      name: "Ana Pérez",
      email: "ana@example.test",
      phone: "809-555-0100",
      rnc: "001-1234567-3",
    },
    { id: "two", name: "Ana Pérez", email: "ana2@example.test", phone: "809-555-0101", rnc: null },
  ];
  assert.equal(findClientDocumentDuplicate(clients, "00112345673", "one"), null);
  assert.equal(findClientDocumentDuplicate(clients, "00112345673", "two")?.id, "one");
  assert.equal(
    findClientNameContactMatches(
      clients,
      { name: " Ana   Pérez ", email: "ana@example.test" },
      "two",
    ).length,
    1,
  );
  assert.equal(
    findClientNameContactMatches(
      clients,
      { name: "Ana Pérez", email: "different@example.test", phone: "809-555-0199" },
      "two",
    ).length,
    1,
  );
});

test("client mutation payload excludes generated and server-managed fields", () => {
  assert.deepEqual(
    pickClientMutationFields({
      id: "client-1",
      name: "Cliente",
      rnc: "001-1234567-3",
      rncNormalized: "00112345673",
      createdAt: "server-time",
      updatedAt: "server-time",
      status: "activo",
    }),
    { id: "client-1", name: "Cliente", rnc: "001-1234567-3", status: "activo" },
  );
});

test("money inputs accept positive precision up to cents without rounding", () => {
  assert.equal(parseMoneyToCents("0.01"), 1);
  assert.equal(parseMoneyToCents("1200"), 120000);
  assert.equal(parseMoneyToCents("12.5"), 1250);
  assert.equal(parseMoneyToCents("0001.50"), 150);
  assert.equal(parseMoneyToCents("12.345"), null);
  assert.equal(parseMoneyToCents("-1"), null);
  assert.equal(parseMoneyToCents("1e2"), null);
  assert.equal(parseMoneyToCents(""), null);
  assert.equal(formatMoneyFromCents(1250), "12.50");
  assert.equal(formatMoneyFromCents(0), "0.00");
});

test("pending payment survives navigation and can only be cleared by its own key", () => {
  const storage = new MemoryStorage();
  const operation = {
    actorId: "actor-a",
    operation: "client_payment",
    creditType: "client",
    creditId: "credit-a",
    idempotencyKey: "key-a",
    request: {
      idempotency_key: "key-a",
      credit_type: "client",
      credit_id: "credit-a",
      amount: "10.00",
    },
  };

  persistPendingCreditPayment(storage, operation);
  assert.deepEqual(readPendingCreditPayment(storage), operation);
  assert.equal(clearPendingCreditPayment(storage, "different-key"), false);
  assert.deepEqual(readPendingCreditPayment(storage), operation);
  assert.equal(clearPendingCreditPayment(storage, "key-a"), true);
  assert.equal(readPendingCreditPayment(storage), null);
});

test("pending idempotency key cannot be overwritten with another debt or payload", () => {
  const storage = new MemoryStorage();
  const operation = {
    actorId: "actor-a",
    operation: "supplier_payment",
    creditType: "supplier",
    creditId: "credit-a",
    idempotencyKey: "key-a",
    request: {
      idempotency_key: "key-a",
      credit_type: "supplier",
      credit_id: "credit-a",
      amount: "10.00",
    },
  };
  persistPendingCreditPayment(storage, operation);
  assert.throws(
    () => persistPendingCreditPayment(storage, { ...operation, creditId: "credit-b" }),
    /pendiente/i,
  );
  assert.throws(
    () =>
      persistPendingCreditPayment(storage, {
        ...operation,
        request: { ...operation.request, amount: "11.00" },
      }),
    /pendiente/i,
  );
  assert.deepEqual(readPendingCreditPayment(storage), operation);
});

test("malformed pending state fails closed instead of permitting a replacement payment", () => {
  const storage = new MemoryStorage();
  storage.setItem("grace-supply.pending-credit-payment.v1", "not-json");
  assert.throws(() => readPendingCreditPayment(storage), /pago pendiente/i);
});

test("payment date uses the Dominican Republic calendar date", () => {
  const shortlyAfterUtcMidnight = new Date("2026-10-27T02:30:00.000Z");
  assert.equal(localDateInDominicanRepublic(shortlyAfterUtcMidnight), "2026-10-26");
});

test("legacy supplier-name matching is used only when no ID exists and the name is unique", () => {
  const suppliers = [
    { id: "supplier-a", name: "Casa Norte" },
    { id: "supplier-b", name: "Casa Norte" },
  ];
  assert.equal(matchesLegacySupplierName(null, "casa norte", suppliers[0], suppliers), false);
  assert.equal(
    matchesLegacySupplierName("supplier-b", "Casa Norte", suppliers[0], [
      { id: "supplier-a", name: "Casa Norte" },
    ]),
    false,
  );
  assert.equal(
    matchesLegacySupplierName(null, " Casa   Norte ", suppliers[0], [
      { id: "supplier-a", name: "Casa Norte" },
    ]),
    true,
  );
});

test("credit summaries exclude annulled documents from original, paid and pending totals", () => {
  assert.deepEqual(
    summarizeCredits([
      { total: 100, paid: 20, balance: 80, status: "parcial" },
      { total: 50, paid: 10, balance: 40, status: "anulada" },
    ]),
    { original: 100, paid: 20, balance: 80 },
  );
});

test("party validation requires a name and validates only an optional supplied email", () => {
  assert.deepEqual(validatePartyForm({ name: "  ", email: "", rnc: "" }), {
    name: "Escribe un nombre o razón social.",
  });
  assert.deepEqual(
    validatePartyForm({ name: "Cliente", email: "bad", rnc: "fiscal text as entered" }),
    { email: "Escribe un correo válido o deja este campo vacío." },
  );
  assert.deepEqual(
    validatePartyForm({
      name: "Proveedor",
      email: "contacto@example.do",
      rnc: "cualquier identificador",
    }),
    {},
  );
});

test("supplier validation checks Dominican document checksums but preserves generic identifiers", () => {
  assert.deepEqual(validatePartyForm({ name: "Proveedor", email: "", rnc: "" }), {});
  assert.deepEqual(validatePartyForm({ name: "Proveedor", email: "", rnc: "001-1234567-3" }), {});
  assert.deepEqual(validatePartyForm({ name: "Proveedor", email: "", rnc: "1-01-12345-1" }), {});
  assert.equal(
    validatePartyForm({ name: "Proveedor", email: "", rnc: "001-1234567-4" }).rnc,
    "Escribe un RNC de 9 dígitos o una cédula de 11 dígitos dominicanos válida; otros documentos pueden ingresarse como texto.",
  );
  assert.equal(
    validatePartyForm({ name: "Proveedor", email: "", rnc: "1-01-12345-2" }).rnc,
    "Escribe un RNC de 9 dígitos o una cédula de 11 dígitos dominicanos válida; otros documentos pueden ingresarse como texto.",
  );
  assert.deepEqual(
    validatePartyForm({ name: "Proveedor", email: "", rnc: "Pasaporte 12345678" }),
    {},
  );
  assert.deepEqual(validatePartyForm({ name: "Proveedor", email: "", rnc: "12345678" }), {});
});
