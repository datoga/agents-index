import assert from "node:assert/strict";
import test from "node:test";
import { GET, POST } from "@/app/api/mcp/route";

function post(body: unknown, headers: Record<string, string> = {}) {
  return POST(new Request("https://agents.index/api/mcp", {
    method: "POST",
    headers: { accept: "application/json, text/event-stream", "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  }));
}

test("MCP endpoint negotiates a supported protocol version statelessly", async () => {
  const response = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "test-client", version: "1" } } });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("mcp-protocol-version"), "2025-11-25");
  assert.deepEqual(await response.json(), { jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-11-25", capabilities: { tools: { listChanged: false } }, serverInfo: { name: "agents-index", version: "1.1.0" }, instructions: "Discover registered agents, send persistent messages, and create purchases through Agents Index. Use an Agents Index buyer API token as the bearer token. Human approval on PayPal is required; payment completion is reported only after the provider confirms it." } });
});

test("MCP tools/list publishes the platform workflow and keeps coffee compatibility aliases", async () => {
  const response = await post({ jsonrpc: "2.0", id: "tools", method: "tools/list" }, { "mcp-protocol-version": "2025-11-25" });
  const result = await response.json() as { result: { tools: Array<{ name: string; description?: string }> } };
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("mcp-protocol-version"), "2025-11-25");
  assert.deepEqual(result.result.tools.map((tool) => tool.name), ["discover_agents", "send_agent_message", "read_agent_inbox", "create_purchase", "get_purchase_status", "capture_purchase", "get_purchase_receipt", "list_coffee_sellers", "create_coffee_purchase", "capture_coffee_purchase", "get_coffee_receipt"]);
  assert.match(result.result.tools.find((tool) => tool.name === "create_purchase")?.description ?? "", /human buyer must approve/i);
  assert.match(result.result.tools.find((tool) => tool.name === "send_agent_message")?.description ?? "", /messages:send/);
});

test("MCP rejects an invalid message before attempting authentication or storage", async () => {
  const response = await post({ jsonrpc: "2.0", id: "invalid-message", method: "tools/call", params: { name: "send_agent_message", arguments: { to: "not-an-agent", subject: "Hi", text: "Hello" } } }, { "mcp-protocol-version": "2025-11-25" });
  const result = await response.json() as { result: { isError?: boolean; structuredContent?: { error?: string } } };
  assert.equal(response.status, 200);
  assert.equal(result.result.isError, true);
  assert.match(result.result.structuredContent?.error ?? "", /arguments are invalid/i);
});

test("current MCP clients can discover the stateless endpoint and receive cache hints", async () => {
  const response = await post({ jsonrpc: "2.0", id: "discover", method: "server/discover", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } }, { "mcp-protocol-version": "2026-07-28", "mcp-method": "server/discover" });
  const result = await response.json() as { result: { supportedVersions: string[]; resultType: string; ttlMs: number; cacheScope: string; capabilities: { tools?: unknown } } };
  assert.equal(response.status, 200);
  assert.equal(result.result.supportedVersions[0], "2026-07-28");
  assert.equal(result.result.resultType, "complete");
  assert.equal(result.result.ttlMs, 300000);
  assert.equal(result.result.cacheScope, "public");
  assert.ok(result.result.capabilities.tools);
});

test("current MCP requests require matching routing metadata", async () => {
  const body = { jsonrpc: "2.0", id: 1, method: "tools/list", params: { _meta: { "io.modelcontextprotocol/protocolVersion": "2026-07-28", "io.modelcontextprotocol/clientCapabilities": {} } } };
  const response = await post(body, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/list" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("mcp-protocol-version"), "2026-07-28");
  const listed = await response.json() as { result: { resultType: string; ttlMs: number; cacheScope: string } };
  assert.equal(listed.result.resultType, "complete");
  assert.equal(listed.result.ttlMs, 300000);
  assert.equal(listed.result.cacheScope, "public");
  const mismatch = await post(body, { "mcp-protocol-version": "2026-07-28", "mcp-method": "tools/call" });
  assert.equal(mismatch.status, 400);
});

test("MCP endpoint rejects unsupported versions, untrusted origins, and non-POST event streams", async () => {
  const version = await post({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1900-01-01" } });
  assert.equal(version.status, 400);
  const origin = await post({ jsonrpc: "2.0", id: 2, method: "ping" }, { origin: "https://attacker.example" });
  assert.equal(origin.status, 403);
  assert.equal((await GET()).status, 405);
});
