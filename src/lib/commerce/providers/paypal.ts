import type { FeePolicy, Money } from "@/lib/commerce/types";
import { formatMoney, parseMoney } from "@/lib/commerce/amount";
import type { PaymentProvider, ProviderOnboarding, ProviderOrder, ProviderSellerStatus, SellerPaymentAccount } from "@/lib/commerce/providers/provider";

type PayPalConfig = {
  clientId: string;
  clientSecret: string;
  partnerId: string;
  attributionId?: string;
  webhookId: string;
  partnerFeesEnabled: boolean;
  baseUrl: string;
};

export class CommerceProviderError extends Error {
  constructor(readonly code: string, message: string, readonly status?: number) {
    super(message);
    this.name = "CommerceProviderError";
  }
}

function readConfig(env: Record<string, string | undefined>): PayPalConfig {
  const clientId = env.PAYPAL_CLIENT_ID?.trim();
  const clientSecret = env.PAYPAL_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) throw new CommerceProviderError("provider_not_configured", "PayPal Sandbox credentials are not configured.");
  const mode = (env.PAYPAL_ENVIRONMENT ?? "sandbox").trim().toLowerCase();
  if (mode !== "sandbox" && mode !== "live") throw new CommerceProviderError("provider_configuration_invalid", "PAYPAL_ENVIRONMENT must be sandbox or live.");
  return {
    clientId,
    clientSecret,
    partnerId: env.PAYPAL_PARTNER_ID?.trim() ?? "",
    attributionId: env.PAYPAL_ATTRIBUTION_ID?.trim() || undefined,
    webhookId: env.PAYPAL_WEBHOOK_ID?.trim() ?? "",
    partnerFeesEnabled: env.PAYPAL_PARTNER_FEES_ENABLED === "true",
    baseUrl: mode === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com",
  };
}

function authAssertion(clientId: string, merchantId: string): string {
  const encodedHeader = Buffer.from(JSON.stringify({ alg: "none" })).toString("base64url");
  const encodedPayload = Buffer.from(JSON.stringify({ iss: clientId, payer_id: merchantId })).toString("base64url");
  return `${encodedHeader}.${encodedPayload}.`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mapOrderStatus(status: unknown): ProviderOrder["status"] {
  if (status === "COMPLETED") return "completed";
  if (status === "VOIDED") return "cancelled";
  if (status === "PAYER_ACTION_REQUIRED" || status === "APPROVED" || status === "SAVED" || status === "CREATED") return "pending_authorization";
  if (status === "DECLINED") return "failed";
  return "processing";
}

function captureIdFrom(value: unknown): string | null {
  if (!isRecord(value) || !Array.isArray(value.purchase_units)) return null;
  for (const unit of value.purchase_units) {
    if (!isRecord(unit) || !isRecord(unit.payments) || !Array.isArray(unit.payments.captures)) continue;
    for (const capture of unit.payments.captures) {
      if (isRecord(capture) && typeof capture.id === "string") return capture.id;
    }
  }
  return null;
}

function normalizedOrder(value: unknown): ProviderOrder {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.status !== "string") {
    throw new CommerceProviderError("provider_response_invalid", "PayPal returned an invalid order response.");
  }
  const links = Array.isArray(value.links) ? value.links : [];
  const approval = links.find((link) => isRecord(link) && ["approve", "payer-action"].includes(String(link.rel)));
  const approvalUrl = isRecord(approval) && typeof approval.href === "string" ? approval.href : "";
  if (approvalUrl) {
    try { new URL(approvalUrl); } catch { throw new CommerceProviderError("provider_response_invalid", "PayPal returned an invalid approval URL."); }
    if (!safePayPalUrl(approvalUrl)) throw new CommerceProviderError("provider_response_invalid", "PayPal returned an unsafe approval URL.");
  }
  let amount: Money | null = null;
  let sellerMerchantId: string | null = null;
  if (Array.isArray(value.purchase_units) && isRecord(value.purchase_units[0])) {
    const unit = value.purchase_units[0];
    if (isRecord(unit.amount) && typeof unit.amount.value === "string" && typeof unit.amount.currency_code === "string") {
      try { amount = parseMoney(unit.amount.value, unit.amount.currency_code); } catch { amount = null; }
    }
    if (isRecord(unit.payee) && typeof unit.payee.merchant_id === "string") sellerMerchantId = unit.payee.merchant_id;
  }
  return {
    provider: "paypal",
    orderId: value.id,
    approvalUrl,
    approved: value.status === "APPROVED" || value.status === "COMPLETED",
    status: mapOrderStatus(value.status),
    captureId: captureIdFrom(value),
    amount,
    sellerMerchantId,
    customId: Array.isArray(value.purchase_units) && isRecord(value.purchase_units[0]) && typeof value.purchase_units[0].custom_id === "string"
      ? value.purchase_units[0].custom_id : null,
  };
}

export class PayPalPaymentProvider implements PaymentProvider {
  readonly id = "paypal" as const;
  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private readonly config: PayPalConfig;

  constructor(
    env: Record<string, string | undefined> = process.env,
    private readonly fetcher: typeof fetch = fetch,
  ) {
    this.config = readConfig(env);
  }

  private async getAccessToken(): Promise<string> {
    if (this.accessToken && Date.now() < this.tokenExpiresAt) return this.accessToken;
    const response = await this.fetcher(`${this.config.baseUrl}/v1/oauth2/token`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64")}`,
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: "grant_type=client_credentials",
      signal: AbortSignal.timeout(10_000),
    });
    const body = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok || typeof body.access_token !== "string") {
      throw new CommerceProviderError("provider_auth_failed", "Unable to authenticate with PayPal.", response.status);
    }
    this.accessToken = body.access_token;
    const expiresIn = typeof body.expires_in === "number" ? body.expires_in : 300;
    this.tokenExpiresAt = Date.now() + Math.max(30, expiresIn - 60) * 1000;
    return this.accessToken;
  }

  private async request(path: string, init: RequestInit = {}, seller?: SellerPaymentAccount): Promise<unknown> {
    const accessToken = await this.getAccessToken();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${accessToken}`);
    headers.set("Accept", "application/json");
    if (init.body) headers.set("Content-Type", "application/json");
    if (seller) headers.set("PayPal-Auth-Assertion", authAssertion(this.config.clientId, seller.merchantId));
    if (this.config.attributionId) headers.set("PayPal-Partner-Attribution-Id", this.config.attributionId);

    const response = await this.fetcher(`${this.config.baseUrl}${path}`, {
      ...init,
      headers,
      signal: init.signal ?? AbortSignal.timeout(15_000),
    });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) {
      const issue = isRecord(body) && Array.isArray(body.details) && isRecord(body.details[0]) ? body.details[0].issue : undefined;
      if (response.status === 401 || response.status === 403) throw new CommerceProviderError("provider_not_enabled", "PayPal multiparty capability or partner approval is unavailable.", response.status);
      throw new CommerceProviderError("provider_request_failed", "PayPal could not process the request.", response.status);
    }
    return body;
  }

  async createOrder(input: {
    paymentId: string; seller: SellerPaymentAccount; amount: Money; platformFee: Money; feePolicy: FeePolicy;
    description: string; returnUrl: string; cancelUrl: string;
  }): Promise<ProviderOrder> {
    if (!input.seller.grantedFeatures.includes("PAYMENT")) throw new CommerceProviderError("seller_not_onboarded", "Seller has not granted PayPal payment permissions.");
    if (input.platformFee.amountMinor > 0n && (!this.config.partnerFeesEnabled || !input.seller.grantedFeatures.includes("PARTNER_FEE"))) {
      throw new CommerceProviderError("provider_feature_unavailable", "PayPal platform fees are not enabled for this seller and platform.");
    }
    const purchaseUnit: Record<string, unknown> = {
      reference_id: input.paymentId,
      custom_id: input.paymentId,
      description: input.description.slice(0, 127),
      payee: { merchant_id: input.seller.merchantId },
      amount: { currency_code: input.amount.currency, value: formatMoney(input.amount) },
    };
    if (input.platformFee.amountMinor > 0n) {
      purchaseUnit.payment_instruction = {
        disbursement_mode: "INSTANT",
        platform_fees: [{ amount: { currency_code: input.platformFee.currency, value: formatMoney(input.platformFee) } }],
      };
    }
    const data = await this.request("/v2/checkout/orders", {
      method: "POST",
      headers: { "PayPal-Request-Id": input.paymentId },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: [purchaseUnit],
        payment_source: { paypal: { experience_context: { return_url: input.returnUrl, cancel_url: input.cancelUrl, user_action: "PAY_NOW" } } },
      }),
    }, input.seller);
    const order = normalizedOrder(data);
    if (!order.approvalUrl) throw new CommerceProviderError("provider_response_invalid", "PayPal did not return a buyer approval URL.");
    return order;
  }

  async getOrder(orderId: string, seller: SellerPaymentAccount): Promise<ProviderOrder> {
    if (!/^[A-Z0-9-]{5,64}$/i.test(orderId)) throw new CommerceProviderError("provider_reference_invalid", "PayPal order reference is invalid.");
    const data = await this.request(`/v2/checkout/orders/${encodeURIComponent(orderId)}`, { method: "GET" }, seller);
    return normalizedOrder(data);
  }

  async captureOrder(orderId: string, seller: SellerPaymentAccount, requestId: string): Promise<ProviderOrder> {
    if (!/^[A-Z0-9-]{5,64}$/i.test(orderId)) throw new CommerceProviderError("provider_reference_invalid", "PayPal order reference is invalid.");
    if (!/^[0-9a-f-]{36}$/i.test(requestId)) throw new CommerceProviderError("provider_reference_invalid", "Payment idempotency reference is invalid.");
    const data = await this.request(`/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {
      method: "POST",
      headers: { "PayPal-Request-Id": requestId },
      body: "{}",
    }, seller);
    return normalizedOrder(data);
  }

  async createSellerOnboarding(input: { trackingId: string; returnUrl: string }): Promise<ProviderOnboarding> {
    if (!this.config.partnerId) throw new CommerceProviderError("provider_not_configured", "PayPal partner ID is not configured.");
    const features = ["PAYMENT", "REFUND"];
    if (this.config.partnerFeesEnabled) features.push("PARTNER_FEE");
    const data = await this.request("/v2/customer/partner-referrals", {
      method: "POST",
      headers: { "PayPal-Request-Id": input.trackingId },
      body: JSON.stringify({
        tracking_id: input.trackingId,
        operations: [{
          operation: "API_INTEGRATION",
          api_integration_preference: {
            rest_api_integration: {
              integration_method: "PAYPAL",
              integration_type: "THIRD_PARTY",
              third_party_details: { features },
            },
          },
        }],
        partner_config_override: { return_url: input.returnUrl, return_url_description: "Return to Agents Index after PayPal seller setup." },
        products: ["EXPRESS_CHECKOUT"],
        legal_consents: [{ type: "SHARE_DATA_CONSENT", granted: true }],
      }),
    }, { merchantId: this.config.partnerId, grantedFeatures: [] });
    if (!isRecord(data) || !Array.isArray(data.links)) throw new CommerceProviderError("provider_response_invalid", "PayPal returned an invalid seller onboarding response.");
    const actionLink = data.links.find((link) => isRecord(link) && link.rel === "action_url");
    const selfLink = data.links.find((link) => isRecord(link) && link.rel === "self");
    const actionUrl = isRecord(actionLink) && typeof actionLink.href === "string" ? actionLink.href : "";
    const selfUrl = isRecord(selfLink) && typeof selfLink.href === "string" ? selfLink.href : "";
    if (!safePayPalUrl(actionUrl) || !selfUrl) throw new CommerceProviderError("provider_response_invalid", "PayPal returned an invalid seller setup link.");
    const referralId = isRecord(data) && typeof data.partner_referral_id === "string" ? data.partner_referral_id : selfUrl.split("/").at(-1);
    if (!referralId) throw new CommerceProviderError("provider_response_invalid", "PayPal did not return a seller referral identifier.");
    return { referralId, trackingId: input.trackingId, actionUrl };
  }

  async getSellerStatus(trackingId: string): Promise<ProviderSellerStatus | null> {
    if (!this.config.partnerId) throw new CommerceProviderError("provider_not_configured", "PayPal partner ID is not configured.");
    const data = await this.request(
      `/v1/customer/partners/${encodeURIComponent(this.config.partnerId)}/merchant-integrations?tracking_id=${encodeURIComponent(trackingId)}`,
      { method: "GET" },
      { merchantId: this.config.partnerId, grantedFeatures: [] },
    );
    const row = Array.isArray(data) ? data[0] : data;
    if (!isRecord(row) || typeof row.merchant_id !== "string") return null;
    const integrations = Array.isArray(row.oauth_integrations) ? row.oauth_integrations : [];
    const granted = new Set<string>();
    const explicitFeatures = row.granted_features ?? row.features;
    if (Array.isArray(explicitFeatures)) {
      for (const feature of explicitFeatures) if (typeof feature === "string") granted.add(feature);
    }
    for (const integration of integrations) {
      if (isRecord(integration) && Array.isArray(integration.oauth_third_party)) {
        for (const item of integration.oauth_third_party) {
          if (isRecord(item) && Array.isArray(item.scopes)) {
            for (const scope of item.scopes) {
              if (typeof scope !== "string") continue;
              if (scope === "https://uri.paypal.com/services/payments/payment/authcapture" || scope === "https://uri.paypal.com/services/payments/realtimepayment") granted.add("PAYMENT");
              if (scope === "https://uri.paypal.com/services/payments/refund") granted.add("REFUND");
              if (scope.includes("partner-fee")) granted.add("PARTNER_FEE");
            }
          }
        }
      }
    }
    return {
      merchantId: row.merchant_id,
      paymentsReceivable: row.payments_receivable === true,
      primaryEmailConfirmed: row.primary_email_confirmed === true,
      grantedFeatures: [...granted],
    };
  }

  async verifyWebhook(headers: Headers, event: unknown): Promise<boolean> {
    if (!this.config.webhookId) throw new CommerceProviderError("provider_not_configured", "PayPal webhook ID is not configured.");
    const transmissionId = headers.get("paypal-transmission-id");
    const transmissionTime = headers.get("paypal-transmission-time");
    const certUrl = headers.get("paypal-cert-url");
    const authAlgo = headers.get("paypal-auth-algo");
    const transmissionSig = headers.get("paypal-transmission-sig");
    if (!transmissionId || !transmissionTime || !certUrl || !authAlgo || !transmissionSig) return false;
    if (!safePayPalUrl(certUrl)) return false;
    const data = await this.request("/v1/notifications/verify-webhook-signature", {
      method: "POST",
      body: JSON.stringify({
        auth_algo: authAlgo,
        cert_url: certUrl,
        transmission_id: transmissionId,
        transmission_sig: transmissionSig,
        transmission_time: transmissionTime,
        webhook_id: this.config.webhookId,
        webhook_event: event,
      }),
    });
    return isRecord(data) && data.verification_status === "SUCCESS";
  }
}

function safePayPalUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "paypal.com" || url.hostname.endsWith(".paypal.com"));
  } catch { return false; }
}

export function getPayPalProvider(): PayPalPaymentProvider {
  return new PayPalPaymentProvider();
}
