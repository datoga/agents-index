import assert from "node:assert/strict";
import test from "node:test";
import { parseMoney } from "../../src/lib/commerce/amount";
import { calculatePlatformFee, configuredFeePolicy } from "../../src/lib/commerce/fees";

test("returns zero when fee policy is disabled", () => {
  assert.deepEqual(calculatePlatformFee(parseMoney("1.00", "EUR"), { percentageBps: 0, fixedMinor: 0 }), { amountMinor: 0n, currency: "EUR" });
});

test("calculates percentage and fixed fees in minor units with half-up rounding", () => {
  assert.deepEqual(calculatePlatformFee(parseMoney("10.00", "EUR"), { percentageBps: 200, fixedMinor: 10 }), { amountMinor: 30n, currency: "EUR" });
  assert.deepEqual(calculatePlatformFee(parseMoney("0.05", "EUR"), { percentageBps: 1000, fixedMinor: 0 }), { amountMinor: 1n, currency: "EUR" });
});

test("selects donation override and never exceeds the payment amount", () => {
  assert.deepEqual(calculatePlatformFee(parseMoney("10.00", "EUR"), {
    percentageBps: 200, fixedMinor: 0, donation: { percentageBps: 0, fixedMinor: 25 },
  }, "donation"), { amountMinor: 25n, currency: "EUR" });
  assert.throws(() => calculatePlatformFee(parseMoney("1.00", "EUR"), { percentageBps: 10_001, fixedMinor: 0 }));
});

test("loads fee policy from configuration with a zero-fee default", () => {
  assert.deepEqual(configuredFeePolicy({}), { percentageBps: 0, fixedMinor: 0 });
  assert.deepEqual(configuredFeePolicy({ PLATFORM_FEE_PERCENT_BPS: "200", PLATFORM_FEE_FIXED_MINOR: "3", DONATION_PLATFORM_FEE_PERCENT_BPS: "0" }), {
    percentageBps: 200, fixedMinor: 3, donation: { percentageBps: 0, fixedMinor: 3 },
  });
  assert.throws(() => configuredFeePolicy({ PLATFORM_FEE_PERCENT_BPS: "12.5" }));
  assert.throws(() => configuredFeePolicy({ PLATFORM_FEE_PERCENT_BPS: "10001" }));
});
