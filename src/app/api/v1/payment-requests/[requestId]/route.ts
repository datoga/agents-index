import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { readPaymentRequest } from "@/lib/commerce/service";
import { commerceErrorResponse, paymentRequestResponse } from "@/lib/commerce/http";
import { error, json } from "@/lib/http";

export async function GET(request: Request, context: { params: Promise<{ requestId: string }> }): Promise<Response> {
  const { requestId } = await context.params;
  if (!z.uuid().safeParse(requestId).success) return error("Invalid payment request ID.", 400, "invalid_request");
  let accountId: string | undefined;
  if (request.headers.has("authorization")) {
    const principal = await authenticateAgent(request, "payments:read");
    if (!isAgentPrincipal(principal)) return principal;
    accountId = principal.accountId;
  }
  try {
    const paymentRequest = await readPaymentRequest(requestId, accountId);
    return json({ payment_request: paymentRequestResponse(paymentRequest) });
  } catch (cause) { return commerceErrorResponse(cause); }
}
