import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { cancelPaymentRequest } from "@/lib/commerce/service";
import { commerceErrorResponse, paymentRequestResponse } from "@/lib/commerce/http";
import { error, json } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ requestId: string }> }): Promise<Response> {
  const principal = await authenticateAgent(request, "commerce:manage");
  if (!isAgentPrincipal(principal)) return principal;
  const { requestId } = await context.params;
  if (!z.uuid().safeParse(requestId).success) return error("Invalid payment request ID.", 400, "invalid_request");
  try {
    const paymentRequest = await cancelPaymentRequest(requestId, principal.accountId);
    return json({ payment_request: paymentRequestResponse(paymentRequest) });
  } catch (cause) { return commerceErrorResponse(cause); }
}
