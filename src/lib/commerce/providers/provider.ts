import type { FeePolicy, Money, PaymentProviderId } from "@/lib/commerce/types";

export type SellerPaymentAccount = {
  merchantId: string;
  grantedFeatures: string[];
};

export type ProviderOrder = {
  provider: PaymentProviderId;
  orderId: string;
  approvalUrl: string;
  approved: boolean;
  status: "pending_authorization" | "processing" | "completed" | "failed" | "cancelled";
  captureId: string | null;
  amount: Money | null;
  sellerMerchantId: string | null;
  customId: string | null;
};

export type ProviderOnboarding = {
  referralId: string;
  trackingId: string;
  actionUrl: string;
};

export type ProviderSellerStatus = {
  merchantId: string;
  paymentsReceivable: boolean;
  primaryEmailConfirmed: boolean;
  grantedFeatures: string[];
};

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  createOrder(input: {
    paymentId: string;
    seller: SellerPaymentAccount;
    amount: Money;
    platformFee: Money;
    feePolicy: FeePolicy;
    description: string;
    returnUrl: string;
    cancelUrl: string;
  }): Promise<ProviderOrder>;
  getOrder(orderId: string, seller: SellerPaymentAccount): Promise<ProviderOrder>;
  captureOrder(orderId: string, seller: SellerPaymentAccount, requestId: string): Promise<ProviderOrder>;
  createSellerOnboarding(input: { trackingId: string; returnUrl: string }): Promise<ProviderOnboarding>;
  getSellerStatus(trackingId: string): Promise<ProviderSellerStatus | null>;
  verifyWebhook(headers: Headers, event: unknown): Promise<boolean>;
}
