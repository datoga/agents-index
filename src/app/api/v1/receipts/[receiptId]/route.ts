import { z } from "zod";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { commerceErrorResponse } from "@/lib/commerce/http";
import { getReceipt } from "@/lib/commerce/service";
import { error, json } from "@/lib/http";

export async function GET(request: Request, context: { params: Promise<{ receiptId: string }> }): Promise<Response> {
  const principal = await authenticateAgent(request, "payments:read");
  if (!isAgentPrincipal(principal)) return principal;
  const { receiptId } = await context.params;
  if (!z.uuid().safeParse(receiptId).success) return error("Invalid receipt ID.", 400, "invalid_request");
  try { return json({ receipt: await getReceipt(principal.accountId, receiptId) }); }
  catch (cause) { return commerceErrorResponse(cause); }
}
