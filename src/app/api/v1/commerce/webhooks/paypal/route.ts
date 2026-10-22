import { CommerceProviderError, getPayPalProvider } from "@/lib/commerce/providers/paypal";
import { CommerceError, processPayPalWebhook } from "@/lib/commerce/service";
import { error, json } from "@/lib/http";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  let event: Record<string, unknown>;
  try {
    const parsed: unknown = JSON.parse(await request.text());
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error("invalid payload");
    event = parsed as Record<string, unknown>;
  } catch {
    return error("Invalid PayPal webhook payload.", 400, "webhook_invalid");
  }

  try {
    const provider = getPayPalProvider();
    if (!await provider.verifyWebhook(request.headers, event)) return error("PayPal webhook signature is invalid.", 401, "webhook_signature_invalid");
    await processPayPalWebhook(event, { provider });
    return json({ received: true });
  } catch (cause) {
    if (cause instanceof CommerceError) return error(cause.message, cause.status, cause.code);
    if (cause instanceof CommerceProviderError) {
      const status = cause.code === "provider_not_configured" ? 503 : cause.code === "provider_not_enabled" ? 424 : 502;
      return error(cause.message, status, cause.code);
    }
    return error("Unable to process PayPal webhook.", 503, "webhook_processing_failed");
  }
}
