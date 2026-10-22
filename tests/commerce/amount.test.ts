import assert from "node:assert/strict";
import test from "node:test";
import { parseMoney } from "../../src/lib/commerce/amount";

test("parses EUR minor units without floating point", () => {
  assert.deepEqual(parseMoney("1.00", "EUR"), { amountMinor: 100n, currency: "EUR" });
  assert.deepEqual(parseMoney("12.3", "EUR"), { amountMinor: 1230n, currency: "EUR" });
});

test("parses zero and three decimal currencies", () => {
  assert.deepEqual(parseMoney("1200", "JPY"), { amountMinor: 1200n, currency: "JPY" });
  assert.deepEqual(parseMoney("1.234", "BHD"), { amountMinor: 1234n, currency: "BHD" });
});

test("rejects invalid precision, notation, non-positive values, and malformed currencies", () => {
  for (const [value, currency] of [
    ["1.001", "EUR"], ["1e2", "EUR"], ["-1.00", "EUR"], ["0", "EUR"], ["NaN", "EUR"], ["1.00", "eur"], ["1.00", "EURO"],
  ]) {
    assert.throws(() => parseMoney(value, currency));
  }
});

test("rejects excessively large values", () => {
  assert.throws(() => parseMoney("999999999999999999999999999999.00", "EUR"));
});
