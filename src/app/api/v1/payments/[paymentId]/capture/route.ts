import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { capturePayment } from "@/lib/commerce/service";
import { commerceErrorResponse, paymentResponse } from "@/lib/commerce/http";
import { error, json } from "@/lib/http";

export async function POST(request: Request, context: { params: Promise<{ paymentId: string }> }): Promise<Response> {
  const principal = await authenticateAgent(request, "payments:create");
  if (!isAgentPrincipal(principal)) return principal;
  const { paymentId } = await context.params;
  if (!z.uuid().safeParse(paymentId).success) return error("Invalid payment ID.", 400, "invalid_request");
  try {
    const payment = await capturePayment({ buyerAccountId: principal.accountId, paymentId });
    return json({ payment: paymentResponse(payment) });
  } catch (cause) { return commerceErrorResponse(cause); }
}
