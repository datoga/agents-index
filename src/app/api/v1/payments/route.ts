import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { createPayment } from "@/lib/commerce/service";
import { commerceErrorResponse, paymentResponse } from "@/lib/commerce/http";
import { parseMoney } from "@/lib/commerce/amount";
import { error, json, readJson } from "@/lib/http";

const schema = z.object({
  recipient: z.string().trim().regex(/^agent:\/\/[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/).optional(),
  amount: z.object({ value: z.string().trim().min(1).max(24), currency: z.string().regex(/^[A-Z]{3}$/) }).strict(),
  type: z.enum(["payment", "donation"]).default("payment"),
  description: z.string().trim().max(500).default(""),
  payment_request_id: z.uuid().optional(),
}).strict().refine((value) => value.recipient !== undefined || value.payment_request_id !== undefined);

export async function POST(request: Request): Promise<Response> {
  const principal = await authenticateAgent(request, "payments:create");
  if (!isAgentPrincipal(principal)) return principal;
  const idempotencyKey = request.headers.get("idempotency-key")?.trim();
  if (!idempotencyKey) return error("Idempotency-Key header is required.", 400, "idempotency_key_required");

  let body: z.infer<typeof schema>;
  try { body = schema.parse(await readJson(request)); }
  catch { return error("Invalid payment request.", 400, "invalid_request"); }

  try {
    const amount = parseMoney(body.amount.value, body.amount.currency);
    const payment = await createPayment({
      buyerAccountId: principal.accountId,
      recipient: body.recipient,
      amount,
      type: body.type,
      description: body.description,
      idempotencyKey,
      paymentRequestId: body.payment_request_id,
    });
    return json({ payment: paymentResponse(payment) }, 201);
  } catch (cause) {
    return commerceErrorResponse(cause);
  }
}
