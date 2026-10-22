import assert from "node:assert/strict";
import test from "node:test";
import { PayPalPaymentProvider } from "../../src/lib/commerce/providers/paypal";

const env = {
  PAYPAL_ENVIRONMENT: "sandbox",
  PAYPAL_CLIENT_ID: "sandbox-client",
  PAYPAL_CLIENT_SECRET: "sandbox-secret",
  PAYPAL_PARTNER_ID: "PARTNER123",
  PAYPAL_ATTRIBUTION_ID: "AGENTS_INDEX_BN",
  PAYPAL_WEBHOOK_ID: "WH-123",
  PAYPAL_PARTNER_FEES_ENABLED: "true",
};

const seller = { merchantId: "SELLER123", grantedFeatures: ["PAYMENT", "REFUND", "PARTNER_FEE"] };

function orderResponse(overrides: Record<string, unknown> = {}) {
  return Response.json({
    id: "ORDER-12345",
    status: "CREATED",
    purchase_units: [{ custom_id: "11111111-1111-4111-8111-111111111111", amount: { value: "10.00", currency_code: "EUR" }, payee: { merchant_id: "SELLER123" } }],
    links: [{ rel: "approve", href: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-12345" }],
    ...overrides,
  });
}

test("creates a seller-targeted PayPal order with approval URL and stable idempotency", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/v1/oauth2/token")) return Response.json({ access_token: "opaque-token", expires_in: 3600 });
    return orderResponse();
  };
  const provider = new PayPalPaymentProvider(env, fetcher);
  const order = await provider.createOrder({
    paymentId: "11111111-1111-4111-8111-111111111111",
    seller,
    amount: { amountMinor: 1000n, currency: "EUR" },
    platformFee: { amountMinor: 20n, currency: "EUR" },
    feePolicy: { percentageBps: 200, fixedMinor: 0 },
    description: "Thank you",
    returnUrl: "https://agents.example/en",
    cancelUrl: "https://agents.example/en",
  });

  assert.deepEqual(order, { provider: "paypal", orderId: "ORDER-12345", approvalUrl: "https://www.sandbox.paypal.com/checkoutnow?token=ORDER-12345", approved: false, status: "pending_authorization", captureId: null, amount: { amountMinor: 1000n, currency: "EUR" }, sellerMerchantId: "SELLER123", customId: "11111111-1111-4111-8111-111111111111" });
  const request = calls.at(-1)!;
  assert.equal(request.url, "https://api-m.sandbox.paypal.com/v2/checkout/orders");
  const headers = new Headers(request.init?.headers);
  assert.equal(headers.get("PayPal-Request-Id"), "11111111-1111-4111-8111-111111111111");
  assert.equal(headers.get("PayPal-Partner-Attribution-Id"), "AGENTS_INDEX_BN");
  const assertion = headers.get("PayPal-Auth-Assertion")!;
  const [, encodedPayload] = assertion.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(encodedPayload!, "base64url").toString()), { iss: "sandbox-client", payer_id: "SELLER123" });
  const body = JSON.parse(String(request.init?.body));
  assert.equal(body.purchase_units[0].payee.merchant_id, "SELLER123");
  assert.equal(body.purchase_units[0].amount.value, "10.00");
  assert.equal(body.purchase_units[0].payment_instruction.platform_fees[0].amount.value, "0.20");
});

test("does not create an order with a fee unless both platform and seller have the fee capability", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async () => { calls += 1; return orderResponse(); };
  const provider = new PayPalPaymentProvider({ ...env, PAYPAL_PARTNER_FEES_ENABLED: "false" }, fetcher);
  await assert.rejects(provider.createOrder({
    paymentId: "11111111-1111-4111-8111-111111111111", seller,
    amount: { amountMinor: 100n, currency: "EUR" }, platformFee: { amountMinor: 1n, currency: "EUR" },
    feePolicy: { percentageBps: 100, fixedMinor: 0 }, description: "", returnUrl: "https://agents.example", cancelUrl: "https://agents.example",
  }), { code: "provider_feature_unavailable" });
  assert.equal(calls, 0);
});

test("rejects sellers without payment permission and unsafe PayPal approval links", async () => {
  const fetcher: typeof fetch = async (input) => String(input).endsWith("/v1/oauth2/token")
    ? Response.json({ access_token: "opaque-token", expires_in: 3600 })
    : orderResponse({ links: [{ rel: "approve", href: "https://evilpaypal.com/checkout" }] });
  const provider = new PayPalPaymentProvider(env, fetcher);
  await assert.rejects(provider.createOrder({
    paymentId: "11111111-1111-4111-8111-111111111111", seller: { merchantId: "SELLER123", grantedFeatures: [] },
    amount: { amountMinor: 100n, currency: "EUR" }, platformFee: { amountMinor: 0n, currency: "EUR" },
    feePolicy: { percentageBps: 0, fixedMinor: 0 }, description: "", returnUrl: "https://agents.example", cancelUrl: "https://agents.example",
  }), { code: "seller_not_onboarded" });

  await assert.rejects(provider.createOrder({
    paymentId: "11111111-1111-4111-8111-111111111111", seller,
    amount: { amountMinor: 100n, currency: "EUR" }, platformFee: { amountMinor: 0n, currency: "EUR" },
    feePolicy: { percentageBps: 0, fixedMinor: 0 }, description: "", returnUrl: "https://agents.example", cancelUrl: "https://agents.example",
  }), { code: "provider_response_invalid" });
});

test("captures and retrieves orders through seller-scoped provider calls", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/v1/oauth2/token")) return Response.json({ access_token: "opaque-token", expires_in: 3600 });
    return orderResponse({ status: "COMPLETED", purchase_units: [{ payments: { captures: [{ id: "CAPTURE-9" }] } }] });
  };
  const provider = new PayPalPaymentProvider(env, fetcher);
  const captured = await provider.captureOrder("ORDER-12345", seller, "11111111-1111-4111-8111-111111111111");
  const read = await provider.getOrder("ORDER-12345", seller);
  assert.equal(captured.status, "completed");
  assert.equal(captured.captureId, "CAPTURE-9");
  assert.equal(read.status, "completed");
  assert.equal(calls[1]?.url, "https://api-m.sandbox.paypal.com/v2/checkout/orders/ORDER-12345/capture");
  assert.equal(new Headers(calls[1]?.init?.headers).get("PayPal-Request-Id"), "11111111-1111-4111-8111-111111111111");
});

test("starts seller onboarding with only supported and configured capabilities", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/v1/oauth2/token")) return Response.json({ access_token: "opaque-token", expires_in: 3600 });
    return Response.json({ partner_referral_id: "REFERRAL-1", links: [
      { rel: "action_url", href: "https://www.sandbox.paypal.com/merchantsignup?token=abc" },
      { rel: "self", href: "https://api-m.sandbox.paypal.com/v2/customer/partner-referrals/REFERRAL-1" },
    ] });
  };
  const provider = new PayPalPaymentProvider(env, fetcher);
  const result = await provider.createSellerOnboarding({ trackingId: "11111111-1111-4111-8111-111111111111", returnUrl: "https://agents.example/en" });
  const body = JSON.parse(String(calls.at(-1)?.init?.body));
  assert.deepEqual(result, { referralId: "REFERRAL-1", trackingId: "11111111-1111-4111-8111-111111111111", actionUrl: "https://www.sandbox.paypal.com/merchantsignup?token=abc" });
  assert.deepEqual(body.operations[0].api_integration_preference.rest_api_integration.third_party_details.features, ["PAYMENT", "REFUND", "PARTNER_FEE"]);
});

test("reads seller payment permissions from PayPal integration status", async () => {
  const fetcher: typeof fetch = async (input) => {
    if (String(input).endsWith("/v1/oauth2/token")) return Response.json({ access_token: "opaque-token", expires_in: 3600 });
    return Response.json({
      merchant_id: "SELLER123",
      tracking_id: "track-1",
      payments_receivable: true,
      primary_email_confirmed: true,
      oauth_integrations: [{ oauth_third_party: [{ scopes: [
        "https://uri.paypal.com/services/payments/payment/authcapture",
        "https://uri.paypal.com/services/payments/refund",
      ] }] }],
    });
  };
  const provider = new PayPalPaymentProvider(env, fetcher);
  assert.deepEqual(await provider.getSellerStatus("track-1"), {
    merchantId: "SELLER123",
    paymentsReceivable: true,
    primaryEmailConfirmed: true,
    grantedFeatures: ["PAYMENT", "REFUND"],
  });
});

test("verifies webhooks through PayPal using the configured webhook ID", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    if (String(input).endsWith("/v1/oauth2/token")) return Response.json({ access_token: "opaque-token", expires_in: 3600 });
    return Response.json({ verification_status: "SUCCESS" });
  };
  const provider = new PayPalPaymentProvider(env, fetcher);
  const headers = new Headers({
    "paypal-transmission-id": "transmission-1",
    "paypal-transmission-time": "2026-10-21T00:00:00Z",
    "paypal-cert-url": "https://api.paypal.com/v1/notifications/certs/CERT-123",
    "paypal-auth-algo": "SHA256withRSA",
    "paypal-transmission-sig": "signature",
  });
  const event = { id: "WH-EVENT-1", event_type: "PAYMENT.CAPTURE.COMPLETED" };
  assert.equal(await provider.verifyWebhook(headers, event), true);
  const verification = calls.at(-1)!;
  assert.equal(verification.url, "https://api-m.sandbox.paypal.com/v1/notifications/verify-webhook-signature");
  assert.equal(JSON.parse(String(verification.init?.body)).webhook_id, "WH-123");
  assert.deepEqual(JSON.parse(String(verification.init?.body)).webhook_event, event);
  const unsafe = new Headers(headers);
  unsafe.set("paypal-cert-url", "https://evil.example/cert");
  assert.equal(await provider.verifyWebhook(unsafe, event), false);
});

test("reports missing PayPal credentials explicitly", () => {
  assert.throws(() => new PayPalPaymentProvider({}), { code: "provider_not_configured" });
});
