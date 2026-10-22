import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { createPaymentRequest } from "@/lib/commerce/service";
import { commerceErrorResponse, paymentRequestResponse } from "@/lib/commerce/http";
import { parseMoney } from "@/lib/commerce/amount";
import { error, json, readJson } from "@/lib/http";

const schema = z.object({
  amount: z.object({ value: z.string().trim().min(1).max(24), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
  type: z.enum(["payment", "donation"]).default("payment"),
  description: z.string().trim().max(500).default(""),
  intended_buyer: z.string().trim().regex(/^agent:\/\/[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/).optional(),
  expires_at: z.string().max(40).optional(),
}).strict();

export async function POST(request: Request): Promise<Response> {
  const principal = await authenticateAgent(request, "commerce:manage");
  if (!isAgentPrincipal(principal)) return principal;
  let body: z.infer<typeof schema>;
  try { body = schema.parse(await readJson(request)); }
  catch { return error("Invalid payment request.", 400, "invalid_request"); }
  let expiresAt: Date | undefined;
  if (body.expires_at) {
    const timestamp = Date.parse(body.expires_at);
    if (!Number.isFinite(timestamp)) return error("expires_at must be a valid date-time.", 400, "invalid_request");
    expiresAt = new Date(timestamp);
  }
  try {
    const paymentRequest = await createPaymentRequest({
      sellerAccountId: principal.accountId,
      amount: parseMoney(body.amount.value, body.amount.currency),
      type: body.type,
      description: body.description,
      intendedBuyer: body.intended_buyer,
      expiresAt,
    });
    return json({ payment_request: paymentRequestResponse(paymentRequest) }, 201);
  } catch (cause) { return commerceErrorResponse(cause); }
}
