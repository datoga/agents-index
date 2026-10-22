import { error } from "@/lib/http";
import { formatMoney } from "@/lib/commerce/amount";
import { CommerceError } from "@/lib/commerce/service";
import type { Payment, PaymentRequest } from "@/lib/commerce/types";

export function commerceErrorResponse(cause: unknown): Response {
  if (cause instanceof CommerceError) return error(cause.message, cause.status, cause.code);
  return error("Unable to process the commerce request.", 500, "internal_error");
}

export function paymentResponse(payment: Payment) {
  return {
    id: payment.id,
    receipt_id: payment.receiptId ?? null,
    from: `agent://${payment.buyerHandle}`,
    to: `agent://${payment.sellerHandle}`,
    payment_request_id: payment.paymentRequestId,
    amount: { value: formatMoney(payment.amount), currency: payment.amount.currency },
    type: payment.type,
    description: payment.description,
    status: payment.status,
    provider: payment.provider,
    authorization_url: payment.approvalUrl,
    platform_fee: { value: formatMoney(payment.platformFee), currency: payment.platformFee.currency },
    created_at: payment.createdAt.toISOString(),
    updated_at: payment.updatedAt.toISOString(),
    completed_at: payment.completedAt?.toISOString() ?? null,
  };
}

export function paymentRequestResponse(request: PaymentRequest) {
  return {
    id: request.id,
    seller: `agent://${request.sellerHandle}`,
    amount: { value: formatMoney(request.amount), currency: request.amount.currency },
    type: request.type,
    description: request.description,
    status: request.status,
    expires_at: request.expiresAt?.toISOString() ?? null,
    created_at: request.createdAt.toISOString(),
  };
}
