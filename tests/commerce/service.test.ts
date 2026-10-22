import assert from "node:assert/strict";
import test from "node:test";
import { canonicalPaymentRequestHash, isMatchingProviderOrder } from "../../src/lib/commerce/service";

const input = {
  buyerAccountId: "buyer-id",
  recipient: "agent://seller-agent",
  amount: { amountMinor: 100n, currency: "EUR" },
  type: "donation" as const,
  description: "Thanks",
  idempotencyKey: "request-12345678",
};
const seller = { merchantId: "MERCHANT-1", grantedFeatures: ["PAYMENT"] };
const order = {
  provider: "paypal" as const,
  orderId: "ORDER-12345",
  approvalUrl: "https://www.sandbox.paypal.com/checkout?token=ORDER-12345",
  approved: true,
  status: "completed" as const,
  captureId: "CAPTURE-123",
  amount: { amountMinor: 100n, currency: "EUR" },
  sellerMerchantId: "MERCHANT-1",
  customId: "payment-123",
};

test("canonical request hash is deterministic and binds seller, amount, currency, purpose, and request ID", () => {
  const original = canonicalPaymentRequestHash(input, "seller-agent");
  assert.equal(canonicalPaymentRequestHash(input, "seller-agent"), original);
  assert.notEqual(canonicalPaymentRequestHash({ ...input, amount: { amountMinor: 101n, currency: "EUR" } }, "seller-agent"), original);
  assert.notEqual(canonicalPaymentRequestHash({ ...input, recipient: "agent://other-agent" }, "other-agent"), original);
  assert.notEqual(canonicalPaymentRequestHash({ ...input, type: "payment" }, "seller-agent"), original);
  assert.notEqual(canonicalPaymentRequestHash(input, "other-agent"), original);
});

test("provider order reconciliation binds payment ID, recipient merchant, amount, and currency", () => {
  assert.equal(isMatchingProviderOrder(order, { paymentId: "payment-123", amount: { amountMinor: 100n, currency: "EUR" }, seller }), true);
  assert.equal(isMatchingProviderOrder({ ...order, customId: "another-payment" }, { paymentId: "payment-123", amount: order.amount!, seller }), false);
  assert.equal(isMatchingProviderOrder({ ...order, sellerMerchantId: "OTHER" }, { paymentId: "payment-123", amount: order.amount!, seller }), false);
  assert.equal(isMatchingProviderOrder({ ...order, amount: { amountMinor: 101n, currency: "EUR" } }, { paymentId: "payment-123", amount: order.amount!, seller }), false);
  assert.equal(isMatchingProviderOrder({ ...order, amount: { amountMinor: 100n, currency: "USD" } }, { paymentId: "payment-123", amount: order.amount!, seller }), false);
});
