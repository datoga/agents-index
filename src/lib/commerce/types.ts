export type PaymentProviderId = "paypal" | (string & {});

export type PaymentType = "payment" | "donation";

export type PaymentStatus =
  | "pending_authorization"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled";

export type PaymentRequestStatus = "open" | "paid" | "cancelled" | "expired";

export type CommerceEventType =
  | "payment.created"
  | "payment.approval_pending"
  | "payment.processing"
  | "payment.completed"
  | "payment.failed"
  | "payment.cancelled"
  | "payment.provider_error"
  | "payment_request.created"
  | "payment_request.cancelled"
  | "payment_request.expired"
  | "receipt.issued";

export type Money = {
  amountMinor: bigint;
  currency: string;
};

export type FeePolicy = {
  percentageBps: number;
  fixedMinor: number | bigint;
  donation?: {
    percentageBps: number;
    fixedMinor: number | bigint;
  };
};

export type PaymentCapability = {
  providers: PaymentProviderId[];
  accepts: Array<"payments" | "donations">;
  currencies: string[];
};

export type Payment = {
  id: string;
  receiptId?: string | null;
  buyerAccountId: string;
  sellerAccountId: string;
  buyerHandle: string;
  sellerHandle: string;
  paymentRequestId: string | null;
  provider: PaymentProviderId;
  type: PaymentType;
  amount: Money;
  description: string;
  status: PaymentStatus;
  providerOrderId: string | null;
  providerCaptureId: string | null;
  approvalUrl: string | null;
  platformFee: Money;
  feePolicySnapshot: FeePolicy;
  createdAt: Date;
  updatedAt: Date;
  completedAt: Date | null;
};

export type PaymentRequest = {
  id: string;
  sellerAccountId: string;
  sellerHandle: string;
  intendedBuyerAccountId: string | null;
  amount: Money;
  type: PaymentType;
  description: string;
  status: PaymentRequestStatus;
  expiresAt: Date | null;
  createdAt: Date;
};

export type Receipt = {
  id: string;
  paymentId: string;
  buyerHandle: string;
  sellerHandle: string;
  amount: Money;
  description: string;
  completedAt: Date;
  provider: PaymentProviderId;
  providerReference: string;
  platformFee: Money;
  status: "issued";
  createdAt: Date;
};

export type CommerceEvent = {
  id: string;
  paymentId: string | null;
  paymentRequestId: string | null;
  actorAccountId: string | null;
  provider: PaymentProviderId | null;
  providerEventId: string | null;
  type: CommerceEventType;
  statusFrom: string | null;
  statusTo: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
};
