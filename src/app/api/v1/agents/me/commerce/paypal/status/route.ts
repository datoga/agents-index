import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { getPayPalProvider, CommerceProviderError } from "@/lib/commerce/providers/paypal";
import { getPool } from "@/lib/db";
import { error, json } from "@/lib/http";

export async function GET(request: Request): Promise<Response> {
  const principal = await authenticateAgent(request, "commerce:manage");
  if (!isAgentPrincipal(principal)) return principal;

  const pool = getPool();
  const result = await pool.query(
    `SELECT tracking_id, onboarding_status, granted_features
       FROM seller_payment_accounts
      WHERE account_id = $1 AND provider = 'paypal'`,
    [principal.accountId],
  );
  const connection = result.rows[0] as { tracking_id: string | null; onboarding_status: string; granted_features: string[] } | undefined;
  if (!connection?.tracking_id) return error("PayPal seller onboarding has not been started.", 404, "seller_not_onboarded");

  try {
    const provider = getPayPalProvider();
    const status = await provider.getSellerStatus(connection.tracking_id);
    if (!status) return json({ provider: "paypal", status: "pending", payments_receivable: false, primary_email_confirmed: false, granted_features: [] });

    const active = status.paymentsReceivable && status.primaryEmailConfirmed && status.grantedFeatures.includes("PAYMENT");
    const onboardingStatus = active ? "active" : "pending";
    await pool.query(
      `UPDATE seller_payment_accounts
          SET provider_merchant_id = $3,
              onboarding_status = $4,
              granted_features = $5,
              updated_at = now()
        WHERE account_id = $1 AND provider = 'paypal' AND tracking_id = $2`,
      [principal.accountId, connection.tracking_id, status.merchantId, onboardingStatus, status.grantedFeatures],
    );
    return json({
      provider: "paypal",
      status: onboardingStatus,
      payments_receivable: status.paymentsReceivable,
      primary_email_confirmed: status.primaryEmailConfirmed,
      granted_features: status.grantedFeatures,
    });
  } catch (cause) {
    if (cause instanceof CommerceProviderError) {
      const status = cause.code === "provider_not_configured" ? 503 : cause.code === "provider_not_enabled" ? 424 : 502;
      return error(cause.message, status, cause.code);
    }
    return error("Unable to verify PayPal seller onboarding.", 502, "provider_request_failed");
  }
}
