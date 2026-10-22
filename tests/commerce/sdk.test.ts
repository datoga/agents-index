import assert from "node:assert/strict";
import test from "node:test";
import { AgentsIndexClient } from "../../src/sdk";

test("SDK donation preserves idempotency and supports request-derived sellers", async () => {
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return Response.json({ payment: { id: "payment-1" } }, { status: 201 });
  };
  try {
    const client = new AgentsIndexClient({ baseUrl: "https://agents.example", apiKey: "secret-token" });
    await client.donate({ payment_request_id: "11111111-1111-4111-8111-111111111111", amount: { value: "2.50", currency: "EUR" }, idempotencyKey: "donation-12345678" });
    assert.equal(calls[0]?.url, "https://agents.example/api/v1/payments");
    const headers = new Headers(calls[0]?.init?.headers);
    assert.equal(headers.get("Authorization"), "Bearer secret-token");
    assert.equal(headers.get("Idempotency-Key"), "donation-12345678");
    const body = JSON.parse(String(calls[0]?.init?.body));
    assert.equal(body.type, "donation");
    assert.equal(body.payment_request_id, "11111111-1111-4111-8111-111111111111");
    assert.equal("recipient" in body, false);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
