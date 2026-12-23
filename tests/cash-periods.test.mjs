import test from "node:test";
import assert from "node:assert/strict";
import { cashHistoryDateRange, santoDomingoDate } from "../src/lib/cashPeriods.js";

test("cash history day uses America/Santo_Domingo across UTC date boundary", () => {
  assert.equal(santoDomingoDate(new Date("2026-12-24T02:30:00.000Z")), "2026-12-23");
  assert.deepEqual(cashHistoryDateRange("today", "", "", new Date("2026-12-24T02:30:00.000Z")), {
    from: "2026-12-23",
    to: "2026-12-23",
    error: null,
  });
});

test("cash history periods are inclusive and custom ranges are validated", () => {
  assert.deepEqual(cashHistoryDateRange("last7", "", "", new Date("2026-12-23T16:00:00.000Z")), {
    from: "2026-12-17",
    to: "2026-12-23",
    error: null,
  });
  assert.deepEqual(cashHistoryDateRange("month", "", "", new Date("2026-12-23T16:00:00.000Z")), {
    from: "2026-12-01",
    to: "2026-12-23",
    error: null,
  });
  assert.ok(cashHistoryDateRange("custom", "2026-12-24", "2026-12-23").error);
  assert.ok(cashHistoryDateRange("custom", "bad", "2026-12-23").error);
});
