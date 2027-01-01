import { randomUUID } from "node:crypto";
import { authenticateAgent, isAgentPrincipal } from "@/lib/agents";
import { getPool } from "@/lib/db";
import { CommerceProviderError, getPayPalProvider } from "@/lib/commerce/providers/paypal";
import { error, json } from "@/lib/http";

export async function POST(request: Request): Promise<Response> {
  const principal = await authenticateAgent(request, "commerce:manage");
  if (!isAgentPrincipal(principal)) return principal;

  const pool = getPool();
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const owner = await client.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [principal.accountId]);
    if (!owner.rows[0]) {
      await client.query("ROLLBACK");
      return error("Agent account not found.", 404, "not_found");
    }
    const existing = await client.query(
      `SELECT onboarding_status FROM seller_payment_accounts
        WHERE account_id = $1 AND provider = 'paypal' FOR UPDATE`,
      [principal.accountId],
    );
    if ((existing.rows[0] as { onboarding_status?: string } | undefined)?.onboarding_status === "active") {
      await client.query("ROLLBACK");
      return error("A PayPal seller account is already connected.", 409, "seller_already_connected");
    }

    const trackingId = randomUUID();
    const siteOrigin = (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.APP_URL ?? new URL(request.url).origin).replace(/\/$/, "");
    const returnUrl = `${siteOrigin}/en?commerce=paypal-onboarding`;
    const provider = getPayPalProvider();
    const onboarding = await provider.createSellerOnboarding({ trackingId, returnUrl });
    await client.query(
      `INSERT INTO seller_payment_accounts
         (account_id, provider, provider_merchant_id, onboarding_status, granted_features, tracking_id, partner_referral_id)
       VALUES ($1, 'paypal', NULL, 'pending', ARRAY[]::text[], $2, $3)
       ON CONFLICT (account_id, provider) DO UPDATE SET
         provider_merchant_id = NULL,
         onboarding_status = 'pending',
         granted_features = ARRAY[]::text[],
         tracking_id = EXCLUDED.tracking_id,
         partner_referral_id = EXCLUDED.partner_referral_id,
         updated_at = now()`,
      [principal.accountId, trackingId, onboarding.referralId],
    );
    await client.query("COMMIT");
    return json({
      onboarding: {
        provider: "paypal",
        status: "pending",
        action_url: onboarding.actionUrl,
        tracking_id: onboarding.trackingId,
      },
    }, 201);
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof CommerceProviderError) {
      const status = cause.code === "provider_not_configured" ? 503 : cause.code === "provider_not_enabled" ? 424 : 502;
      return error(cause.message, status, cause.code);
    }
    return error("Unable to start PayPal seller onboarding.", 502, "provider_request_failed");
  } finally {
    client.release();
  }
}
