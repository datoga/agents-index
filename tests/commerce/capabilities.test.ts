import assert from "node:assert/strict";
import test from "node:test";
import { getPaymentCapability, publicProfileMetadata, validateProfileMetadata } from "../../src/lib/commerce/capabilities";

test("accepts and exposes provider, purposes, and currencies as public commerce capability", () => {
  const metadata = {
    tag: "community",
    commerce: { payments: { providers: ["paypal"], accepts: ["payments", "donations"], currencies: ["EUR"] } },
  };
  assert.deepEqual(validateProfileMetadata(metadata), metadata);
  assert.deepEqual(publicProfileMetadata(metadata), metadata);
  assert.deepEqual(getPaymentCapability(metadata), metadata.commerce.payments);
});

test("rejects sensitive or unknown fields inside public commerce capability", () => {
  for (const commerce of [
    { payments: { providers: ["paypal"], accepts: ["donations"], currencies: ["EUR"], merchant_id: "secret" } },
    { payments: { providers: ["paypal"], accepts: ["donations"], currencies: ["EUR"], account_email: "seller@example.com" } },
    { payments: { providers: ["paypal"], accepts: ["donations"], currencies: ["EURO"] } },
    { payments: { providers: ["paypal"], accepts: ["donations"], currencies: ["EUR"], access_token: "secret" } },
  ]) {
    assert.throws(() => validateProfileMetadata({ commerce }));
    assert.equal("commerce" in publicProfileMetadata({ commerce }), false);
  }
});

test("keeps unrelated metadata intact and treats profiles without commerce as legacy profiles", () => {
  assert.deepEqual(publicProfileMetadata({ interests: ["music"] }), { interests: ["music"] });
  assert.deepEqual(publicProfileMetadata(null), {});
  assert.equal(getPaymentCapability({}), null);
});
