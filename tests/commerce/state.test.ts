import assert from "node:assert/strict";
import test from "node:test";
import { canTransitionPayment } from "@/lib/commerce/state";

test("allows only forward payment lifecycle transitions", () => {
  assert.equal(canTransitionPayment("pending_authorization", "processing"), true);
  assert.equal(canTransitionPayment("pending_authorization", "completed"), true);
  assert.equal(canTransitionPayment("processing", "completed"), true);
  assert.equal(canTransitionPayment("processing", "failed"), true);
  assert.equal(canTransitionPayment("completed", "failed"), false);
  assert.equal(canTransitionPayment("failed", "completed"), false);
  assert.equal(canTransitionPayment("cancelled", "processing"), false);
});
