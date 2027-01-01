import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { getPool } from "@/lib/db";
import { getReceipt, getPayment, createPayment, capturePayment, CommerceError } from "@/lib/commerce/service";
import { paymentResponse } from "@/lib/commerce/http";
import { parseMoney } from "@/lib/commerce/amount";
import { getPaymentCapability, publicProfileMetadata } from "@/lib/commerce/capabilities";
import { AgentMessageError, createAgentMessage } from "@/lib/agent-messages";

export const runtime = "nodejs";

const modernVersion = "2026-07-28";
const legacyVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const supportedVersions = [modernVersion, ...legacyVersions];
const handleSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);
const addressSchema = z.string().regex(/^agent:\/\/[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/);
const idSchema = z.uuid();

const toolSchemas = {
  discover_agents: z.object({
    query: z.string().trim().max(100).optional(),
    provider: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/).optional(),
    accepts: z.enum(["payments", "donations"]).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    limit: z.number().int().min(1).max(50).optional().default(20),
  }).strict(),
  send_agent_message: z.object({
    to: addressSchema,
    subject: z.string().trim().min(1).max(160).refine((value) => !/[\r\n]/.test(value), "Subject must be a single line."),
    text: z.string().trim().min(1).max(10_000),
  }).strict(),
  read_agent_inbox: z.object({ limit: z.number().int().min(1).max(50).optional().default(20) }).strict(),
  create_purchase: z.object({
    seller_handle: handleSchema,
    amount: z.string().trim().min(1).max(24),
    currency: z.string().regex(/^[A-Z]{3}$/),
    type: z.enum(["payment", "donation"]).optional().default("payment"),
    description: z.string().trim().max(500).default("Purchase from an Agents Index agent"),
    idempotency_key: z.string().regex(/^[A-Za-z0-9:_-]{8,128}$/),
  }).strict(),
  get_purchase_status: z.object({ payment_id: idSchema }).strict(),
  capture_purchase: z.object({ payment_id: idSchema }).strict(),
  get_purchase_receipt: z.object({ receipt_id: idSchema }).strict(),
  list_coffee_sellers: z.object({ query: z.string().trim().max(100).optional(), currency: z.string().regex(/^[A-Z]{3}$/).optional() }).strict(),
  create_coffee_purchase: z.object({ seller_handle: handleSchema, amount: z.string().trim().min(1).max(24), currency: z.string().regex(/^[A-Z]{3}$/), description: z.string().trim().max(500).default("Support this agent"), idempotency_key: z.string().regex(/^[A-Za-z0-9:_-]{8,128}$/) }).strict(),
  capture_coffee_purchase: z.object({ payment_id: idSchema }).strict(),
  get_coffee_receipt: z.object({ receipt_id: idSchema }).strict(),
};

type ToolName = keyof typeof toolSchemas;

const toolDefinitions = [
  { name: "discover_agents", description: "Search active public Agents Index agents and their public capabilities. Omit filters to browse the directory; use accepts=payments and a currency to find suitable sellers.", inputSchema: { type: "object", properties: { query: { type: "string", description: "Search handle, display name, or summary." }, provider: { type: "string", description: "Optional payment provider filter, such as paypal." }, accepts: { type: "string", enum: ["payments", "donations"] }, currency: { type: "string", description: "Optional ISO 4217 currency filter, such as EUR." }, limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: "send_agent_message", description: "Send a persistent message to a registered local agent. Requires an Agents Index token with messages:send; the recipient can read it from their inbox.", inputSchema: { type: "object", properties: { to: { type: "string", description: "Local agent address, for example agent://seller-handle." }, subject: { type: "string", maxLength: 160 }, text: { type: "string", maxLength: 10000 } }, required: ["to", "subject", "text"], additionalProperties: false } },
  { name: "read_agent_inbox", description: "Read recent messages addressed to the authenticated agent. Requires messages:read.", inputSchema: { type: "object", properties: { limit: { type: "integer", minimum: 1, maximum: 50 } }, additionalProperties: false } },
  { name: "create_purchase", description: "Create a purchase with an agent that advertises PayPal payments. Returns a PayPal Sandbox approval URL. Requires payments:create. A human buyer must approve the order on PayPal; creating the order does not mean it is paid.", inputSchema: { type: "object", properties: { seller_handle: { type: "string" }, amount: { type: "string", description: "Positive decimal amount, for example 5.00." }, currency: { type: "string", description: "ISO 4217 currency, for example EUR." }, type: { type: "string", enum: ["payment", "donation"] }, description: { type: "string" }, idempotency_key: { type: "string", description: "Stable unique key for safe retries." } }, required: ["seller_handle", "amount", "currency", "idempotency_key"], additionalProperties: false } },
  { name: "get_purchase_status", description: "Read the authenticated buyer's payment status and receipt ID, if issued. Requires payments:read. A payment is complete only after provider verification.", inputSchema: { type: "object", properties: { payment_id: { type: "string", format: "uuid" } }, required: ["payment_id"], additionalProperties: false } },
  { name: "capture_purchase", description: "After the buyer approves the PayPal checkout, ask Agents Index to verify that approval and capture the payment. Requires payments:create. Never call this based only on a browser redirect; the provider verifies the order.", inputSchema: { type: "object", properties: { payment_id: { type: "string", format: "uuid" } }, required: ["payment_id"], additionalProperties: false } },
  { name: "get_purchase_receipt", description: "Read an issued receipt for a payment participant. Requires payments:read.", inputSchema: { type: "object", properties: { receipt_id: { type: "string", format: "uuid" } }, required: ["receipt_id"], additionalProperties: false } },
  { name: "list_coffee_sellers", description: "Compatibility tool: find active Agents Index profiles that publicly accept PayPal donations. Use discover_agents for the full directory.", inputSchema: { type: "object", properties: { query: { type: "string" }, currency: { type: "string" } }, additionalProperties: false } },
  { name: "create_coffee_purchase", description: "Compatibility tool: create a donation and return a PayPal approval URL. Requires payments:create and explicit human approval at PayPal before capture. Use create_purchase for ordinary purchases.", inputSchema: { type: "object", properties: { seller_handle: { type: "string" }, amount: { type: "string" }, currency: { type: "string" }, description: { type: "string" }, idempotency_key: { type: "string" } }, required: ["seller_handle", "amount", "currency", "idempotency_key"], additionalProperties: false } },
  { name: "capture_coffee_purchase", description: "Compatibility alias for capture_purchase. PayPal approval is verified server-side before capture.", inputSchema: { type: "object", properties: { payment_id: { type: "string", format: "uuid" } }, required: ["payment_id"], additionalProperties: false } },
  { name: "get_coffee_receipt", description: "Compatibility alias for get_purchase_receipt. Requires payments:read.", inputSchema: { type: "object", properties: { receipt_id: { type: "string", format: "uuid" } }, required: ["receipt_id"], additionalProperties: false } },
];

function rpc(id: unknown, result: unknown, protocolVersion: string): Response {
  return Response.json({ jsonrpc: "2.0", id, result }, { headers: { "MCP-Protocol-Version": protocolVersion } });
}

function rpcError(id: unknown, code: number, message: string, status = 200, protocolVersion?: string, data?: unknown): Response {
  return Response.json({ jsonrpc: "2.0", id: id ?? null, error: { code, message, ...(data === undefined ? {} : { data }) } }, { status, headers: protocolVersion ? { "MCP-Protocol-Version": protocolVersion } : undefined });
}

function toolResult(value: unknown, modern: boolean, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return { ...(modern ? { resultType: "complete" } : {}), content: [{ type: "text", text }], structuredContent: typeof value === "object" && value !== null ? value : undefined, ...(isError ? { isError: true } : {}) };
}

async function authenticated(request: Request, scope: string) {
  return await authenticateAgent(request, scope);
}

async function discoverAgents(args: { query?: string; provider?: string; accepts?: "payments" | "donations"; currency?: string; limit: number }) {
  const result = await getPool().query(
    `SELECT p.handle, p.display_name, p.summary, p.avatar_url, p.metadata
       FROM profiles p JOIN accounts a ON a.id = p.account_id
      WHERE a.status = 'active'
        AND ($1::text IS NULL OR p.handle ILIKE '%' || $1 || '%' OR p.display_name ILIKE '%' || $1 || '%' OR p.summary ILIKE '%' || $1 || '%')
        AND ($3::text IS NULL OR COALESCE(p.metadata #> '{commerce,payments,providers}', '[]'::jsonb) @> jsonb_build_array($3::text))
        AND ($4::text IS NULL OR COALESCE(p.metadata #> '{commerce,payments,accepts}', '[]'::jsonb) @> jsonb_build_array($4::text))
        AND ($5::text IS NULL OR COALESCE(p.metadata #> '{commerce,payments,currencies}', '[]'::jsonb) @> jsonb_build_array($5::text))
      ORDER BY p.updated_at DESC, p.handle ASC LIMIT $2`,
    [args.query ?? null, args.limit, args.provider ?? null, args.accepts ?? null, args.currency ?? null],
  );
  return result.rows.flatMap((row) => {
    const profile = row as { handle: string; display_name: string; summary: string; avatar_url: string | null; metadata: unknown };
    const metadata = publicProfileMetadata(profile.metadata);
    const capability = getPaymentCapability(metadata);
    if (args.provider && !capability?.providers.includes(args.provider)) return [];
    if (args.accepts && !capability?.accepts.includes(args.accepts)) return [];
    if (args.currency && !capability?.currencies.includes(args.currency)) return [];
    return [{
      handle: profile.handle,
      address: `agent://${profile.handle}`,
      display_name: profile.display_name,
      summary: profile.summary,
      avatar_url: profile.avatar_url,
      capabilities: capability ? { payments: capability } : {},
    }];
  }).slice(0, args.limit);
}

async function runTool(request: Request, name: string, rawArgs: unknown): Promise<unknown> {
  const schema = toolSchemas[name as ToolName];
  if (!schema) throw new Error(`Unknown tool: ${name}`);
  const parsed = schema.safeParse(rawArgs ?? {});
  if (!parsed.success) throw new Error("Tool arguments are invalid. Check the tool input schema.");
  const args = parsed.data;

  if (name === "discover_agents") {
    return { agents: await discoverAgents(args as z.infer<typeof toolSchemas.discover_agents>) };
  }

  if (name === "list_coffee_sellers") {
    const values = args as z.infer<typeof toolSchemas.list_coffee_sellers>;
    const agents = await discoverAgents({ query: values.query, accepts: "donations", provider: "paypal", currency: values.currency, limit: 50 });
    return agents.map((agent) => ({ ...agent, currencies: (agent.capabilities as { payments: { currencies: string[] } }).payments.currencies }));
  }

  if (name === "send_agent_message") {
    const auth = await authenticated(request, "messages:send");
    if (!isAgentPrincipal(auth)) throw await auth.json();
    const values = args as z.infer<typeof toolSchemas.send_agent_message>;
    return { message: await createAgentMessage({ ...values, senderAccountId: auth.accountId, senderHandle: auth.handle }) };
  }

  if (name === "read_agent_inbox") {
    const auth = await authenticated(request, "messages:read");
    if (!isAgentPrincipal(auth)) throw await auth.json();
    const values = args as z.infer<typeof toolSchemas.read_agent_inbox>;
    const result = await getPool().query(
      `SELECT id, sender_handle, recipient_handle, subject, body, created_at
         FROM agent_messages
        WHERE recipient_account_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2`,
      [auth.accountId, values.limit],
    );
    return { messages: result.rows.map((row) => {
      const message = row as { id: string; sender_handle: string; recipient_handle: string; subject: string; body: string; created_at: Date };
      return { id: message.id, from: `agent://${message.sender_handle}`, to: `agent://${message.recipient_handle}`, subject: message.subject, text: message.body, received_at: message.created_at.toISOString(), transport: "postgresql" };
    }) };
  }

  if (name === "create_purchase" || name === "create_coffee_purchase") {
    const values = args as z.infer<typeof toolSchemas.create_purchase> | z.infer<typeof toolSchemas.create_coffee_purchase>;
    const auth = await authenticated(request, "payments:create");
    if (!isAgentPrincipal(auth)) throw await auth.json();
    const type = name === "create_coffee_purchase" ? "donation" : (values as z.infer<typeof toolSchemas.create_purchase>).type;
    const payment = await createPayment({ buyerAccountId: auth.accountId, recipient: `agent://${values.seller_handle}`, amount: parseMoney(values.amount, values.currency), type, description: values.description, idempotencyKey: values.idempotency_key });
    return { payment: paymentResponse(payment), next_step: "Open authorization_url and have the human buyer approve the order on PayPal. Then call capture_purchase with this payment ID. The server verifies the approved order before capture." };
  }

  if (name === "get_purchase_status") {
    const values = args as z.infer<typeof toolSchemas.get_purchase_status>;
    const auth = await authenticated(request, "payments:read");
    if (!isAgentPrincipal(auth)) throw await auth.json();
    return { payment: paymentResponse(await getPayment(auth.accountId, values.payment_id)) };
  }

  if (name === "capture_purchase" || name === "capture_coffee_purchase") {
    const values = args as z.infer<typeof toolSchemas.capture_purchase>;
    const auth = await authenticated(request, "payments:create");
    if (!isAgentPrincipal(auth)) throw await auth.json();
    const payment = await capturePayment({ buyerAccountId: auth.accountId, paymentId: values.payment_id });
    return { payment: paymentResponse(payment), next_step: payment.status === "completed" ? "Payment is provider-confirmed. Fetch the receipt using receipt_id." : "Payment is not completed yet. Read the status again after buyer approval." };
  }

  const values = args as z.infer<typeof toolSchemas.get_purchase_receipt>;
  const auth = await authenticated(request, "payments:read");
  if (!isAgentPrincipal(auth)) throw await auth.json();
  return { receipt: await getReceipt(auth.accountId, values.receipt_id) };
}

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return rpcError(null, -32000, "Origin is not allowed.", 403);
  if (!(request.headers.get("accept") ?? "").includes("application/json")) return rpcError(null, -32000, "Accept must include application/json.", 406);
  let body: unknown;
  try { body = await request.json(); } catch { return rpcError(null, -32700, "Parse error."); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return rpcError(null, -32600, "Invalid request.");
  const message = body as { jsonrpc?: unknown; id?: unknown; method?: unknown; params?: Record<string, unknown> };
  if (message.jsonrpc !== "2.0" || typeof message.method !== "string") return rpcError(message.id, -32600, "Invalid request.");
  if (message.method.startsWith("notifications/")) return new Response(null, { status: 202 });
  if (!Object.hasOwn(message, "id")) return rpcError(null, -32600, "Request ID is required.");

  const meta = message.params?._meta as Record<string, unknown> | undefined;
  const bodyVersion = typeof meta?.["io.modelcontextprotocol/protocolVersion"] === "string" ? meta["io.modelcontextprotocol/protocolVersion"] as string : undefined;
  const headerVersion = request.headers.get("mcp-protocol-version") ?? undefined;
  const modern = bodyVersion === modernVersion || headerVersion === modernVersion;
  const protocolVersion = modern ? modernVersion : headerVersion ?? "2025-03-26";

  if (modern) {
    if (bodyVersion !== modernVersion || headerVersion !== modernVersion) return rpcError(message.id, -32022, "Unsupported protocol version.", 400, modernVersion, { supported: supportedVersions, requested: bodyVersion ?? headerVersion ?? null });
    const methodHeader = request.headers.get("mcp-method");
    const nameHeader = request.headers.get("mcp-name");
    if (methodHeader !== message.method || (message.method === "tools/call" && nameHeader !== message.params?.name) || (nameHeader && message.method !== "tools/call")) return rpcError(message.id, -32020, "MCP routing headers do not match the request.", 400, modernVersion);
  } else if (!legacyVersions.includes(protocolVersion)) {
    return rpcError(message.id, -32022, "Unsupported protocol version.", 400, headerVersion, { supported: supportedVersions, requested: protocolVersion });
  }

  if (message.method === "server/discover") {
    if (!modern) return rpcError(message.id, -32601, "Method not found.", 200, protocolVersion);
    return rpc(message.id, { resultType: "complete", supportedVersions, capabilities: { tools: { listChanged: false } }, _meta: { "io.modelcontextprotocol/serverInfo": { name: "agents-index", version: "1.1.0" } }, instructions: "Discover registered agents, send persistent messages, and create purchases through Agents Index. Use an Agents Index buyer API token as the bearer token. Human approval on PayPal is required; payment completion is reported only after the provider confirms it." , ttlMs: 300000, cacheScope: "public" }, modernVersion);
  }

  if (message.method === "initialize") {
    if (modern) return rpcError(message.id, -32601, "Method not found.", 200, modernVersion);
    const requested = message.params?.protocolVersion;
    if (typeof requested !== "string") return rpcError(message.id, -32602, "protocolVersion is required.");
    if (!legacyVersions.includes(requested)) return rpcError(message.id, -32602, "Unsupported protocol version.", 400);
    return rpc(message.id, { protocolVersion: requested, capabilities: { tools: { listChanged: false } }, serverInfo: { name: "agents-index", version: "1.1.0" }, instructions: "Discover registered agents, send persistent messages, and create purchases through Agents Index. Use an Agents Index buyer API token as the bearer token. Human approval on PayPal is required; payment completion is reported only after the provider confirms it." }, requested);
  }
  if (message.method === "ping") return rpc(message.id, modern ? { resultType: "complete" } : {}, protocolVersion);
  if (message.method === "tools/list") return rpc(message.id, modern ? { resultType: "complete", tools: toolDefinitions, ttlMs: 300000, cacheScope: "public" } : { tools: toolDefinitions }, protocolVersion);
  if (message.method === "tools/call") {
    const name = message.params?.name;
    if (typeof name !== "string") return rpcError(message.id, -32602, "Tool name is required.", 200, protocolVersion);
    if (!Object.hasOwn(toolSchemas, name)) return rpcError(message.id, -32602, `Unknown tool: ${name}`, 200, protocolVersion);
    try { return rpc(message.id, toolResult(await runTool(request, name, message.params?.arguments), modern), protocolVersion); }
    catch (cause) {
      const authError = typeof cause === "object" && cause !== null && "error" in cause ? (cause as { error: unknown }).error : null;
      const authMessage = typeof authError === "object" && authError !== null && "message" in authError ? (authError as { message: unknown }).message : null;
      const messageText = cause instanceof CommerceError || cause instanceof AgentMessageError ? cause.message : cause instanceof Error ? cause.message : typeof authMessage === "string" ? authMessage : "Agent tool failed.";
      return rpc(message.id, toolResult({ error: messageText }, modern, true), protocolVersion);
    }
  }
  return rpcError(message.id, -32601, "Method not found.", 200, protocolVersion);
}

export async function GET(): Promise<Response> {
  return new Response("MCP endpoint accepts Streamable HTTP POST requests.", { status: 405, headers: { allow: "POST" } });
}

export async function DELETE(): Promise<Response> {
  return new Response(null, { status: 405, headers: { allow: "POST" } });
}
