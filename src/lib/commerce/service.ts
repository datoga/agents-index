import { createHash } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { getPool } from "@/lib/db";
import { formatMoney, parseMoney } from "@/lib/commerce/amount";
import { calculatePlatformFee, configuredFeePolicy } from "@/lib/commerce/fees";
import { getPaymentCapability } from "@/lib/commerce/capabilities";
import { appendCommerceEvent, connectionFor, findPaymentById, findPaymentByIdempotency, getPaymentRequest, mapPayment, mapPaymentRequest, setPaymentStatus, type PaymentDbRow } from "@/lib/commerce/repository";
import type { FeePolicy, Money, Payment, PaymentProviderId, PaymentRequest, PaymentStatus, PaymentType } from "@/lib/commerce/types";
import { CommerceProviderError, getPayPalProvider } from "@/lib/commerce/providers/paypal";
import type { PaymentProvider, ProviderOrder, SellerPaymentAccount } from "@/lib/commerce/providers/provider";
import { enqueueCommerceNotification, flushCommerceNotifications } from "@/lib/commerce/notifications";
import { canTransitionPayment } from "@/lib/commerce/state";

export class CommerceError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "CommerceError";
  }
}

export type CreatePaymentInput = {
  buyerAccountId: string;
  recipient?: string;
  amount: Money;
  type: PaymentType;
  description: string;
  idempotencyKey: string;
  paymentRequestId?: string;
};

type SellerContext = {
  accountId: string;
  handle: string;
  metadata: Record<string, unknown>;
  seller: SellerPaymentAccount;
};

function objectValue(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function localHandle(uri: string): string {
  const match = /^agent:\/\/([a-z0-9][a-z0-9-]{1,38}[a-z0-9])$/.exec(uri);
  if (!match) throw new CommerceError("invalid_recipient", "Recipient must be a local agent://handle.");
  return match[1]!;
}

export function canonicalPaymentRequestHash(input: CreatePaymentInput, sellerHandle: string): string {
  return createHash("sha256").update(JSON.stringify({
    sellerHandle,
    amountMinor: input.amount.amountMinor.toString(),
    currency: input.amount.currency,
    type: input.type,
    description: input.description,
    paymentRequestId: input.paymentRequestId ?? null,
  })).digest("hex");
}

function providerSeller(row: { provider_merchant_id: string | null; onboarding_status: string; granted_features: string[] } | null): SellerPaymentAccount {
  if (!row || row.onboarding_status !== "active" || !row.provider_merchant_id || !row.granted_features.includes("PAYMENT")) {
    throw new CommerceError("seller_not_onboarded", "Recipient has not connected a ready PayPal seller account.", 409);
  }
  return { merchantId: row.provider_merchant_id, grantedFeatures: row.granted_features };
}

async function loadSellerContext(pool: Pool, handle: string): Promise<SellerContext> {
  const result = await pool.query(
    `SELECT p.account_id, p.handle, p.metadata
       FROM profiles p JOIN accounts a ON a.id = p.account_id
      WHERE p.handle = $1 AND a.status = 'active'`,
    [handle],
  );
  const row = result.rows[0] as { account_id: string; handle: string; metadata: unknown } | undefined;
  if (!row) throw new CommerceError("recipient_not_found", "Recipient agent not found.", 404);
  const metadata = objectValue(row.metadata);
  const capability = getPaymentCapability(metadata);
  const connection = await connectionFor(pool, row.account_id);
  const seller = providerSeller(connection);
  if (!capability?.providers.includes("paypal")) throw new CommerceError("provider_not_supported", "Recipient does not advertise PayPal payments.", 409);
  return { accountId: row.account_id, handle: row.handle, metadata, seller };
}

function assertCapability(context: SellerContext, amount: Money, type: PaymentType): void {
  const capability = getPaymentCapability(context.metadata);
  const accepts = type === "donation" ? "donations" : "payments";
  if (!capability?.accepts.includes(accepts)) throw new CommerceError("payment_type_not_supported", "Recipient does not accept this payment type.", 409);
  if (!capability.currencies.includes(amount.currency)) throw new CommerceError("currency_not_supported", "Recipient does not accept this currency.", 409);
}

export function isMatchingProviderOrder(order: ProviderOrder, input: { paymentId: string; amount: Money; seller: SellerPaymentAccount }): boolean {
  return order.amount !== null
    && order.amount.amountMinor === input.amount.amountMinor
    && order.amount.currency === input.amount.currency
    && order.sellerMerchantId === input.seller.merchantId
    && order.customId === input.paymentId;
}

function providerStatusError(cause: unknown): CommerceError {
  if (cause instanceof CommerceProviderError) {
    const status = cause.code === "provider_not_configured" ? 503 : cause.code === "provider_not_enabled" ? 424 : 502;
    return new CommerceError(cause.code, cause.message, status);
  }
  return new CommerceError("provider_request_failed", "PayPal could not process the request.", 502);
}

export async function createPayment(input: CreatePaymentInput, deps: { pool?: Pool; provider?: PaymentProvider } = {}): Promise<Payment> {
  const pool = deps.pool ?? getPool();
  const amount = input.amount;
  if (amount.amountMinor <= 0n || !/^[A-Z]{3}$/.test(amount.currency)) throw new CommerceError("amount_invalid", "Provide a positive amount and ISO currency.");
  if (!/^[A-Za-z0-9:_-]{8,128}$/.test(input.idempotencyKey)) throw new CommerceError("idempotency_key_invalid", "Provide a valid Idempotency-Key header.");
  const priorPayment = await findPaymentByIdempotency(pool, input.buyerAccountId, input.idempotencyKey);
  if (priorPayment) {
    const priorHash = await pool.query<{ request_hash: string }>("SELECT request_hash FROM payments WHERE id = $1", [priorPayment.id]);
    const recipientMatches = !input.recipient || localHandle(input.recipient) === priorPayment.sellerHandle;
    if (!recipientMatches || priorHash.rows[0]?.request_hash !== canonicalPaymentRequestHash(input, priorPayment.sellerHandle)) {
      throw new CommerceError("idempotency_conflict", "Idempotency-Key was already used for a different payment.", 409);
    }
    if (priorPayment.providerOrderId || priorPayment.status !== "pending_authorization") return priorPayment;
  }
  let handle = input.recipient ? localHandle(input.recipient) : undefined;
  if (input.paymentRequestId) {
    const request = await getPaymentRequest(pool, input.paymentRequestId);
    if (!request) throw new CommerceError("payment_request_not_found", "Payment request not found.", 404);
    if (handle && handle !== request.sellerHandle) throw new CommerceError("payment_request_mismatch", "Recipient does not match the payment request.", 409);
    handle = request.sellerHandle;
  }
  if (!handle) throw new CommerceError("invalid_recipient", "Provide a local recipient or payment request ID.");
  const hash = canonicalPaymentRequestHash(input, handle);

  const client = await pool.connect();
  let payment: Payment;
  let sellerAccount: SellerPaymentAccount;
  let feePolicy: FeePolicy;
  try {
    await client.query("BEGIN");
    const buyer = await client.query(
      `SELECT a.id, p.handle FROM accounts a JOIN profiles p ON p.account_id = a.id
        WHERE a.id = $1 AND a.status = 'active' FOR UPDATE OF a`,
      [input.buyerAccountId],
    );
    if (!buyer.rows[0]) throw new CommerceError("buyer_not_found", "Buyer agent is unavailable.", 404);
    const prior = await findPaymentByIdempotency(client, input.buyerAccountId, input.idempotencyKey);
    if (prior) {
      const hashResult = await client.query("SELECT request_hash FROM payments WHERE id = $1", [prior.id]);
      const priorHash = (hashResult.rows[0] as { request_hash: string }).request_hash;
      if (priorHash !== hash) throw new CommerceError("idempotency_conflict", "Idempotency-Key was already used for a different payment.", 409);
      payment = prior;
      feePolicy = prior.feePolicySnapshot;
      if (payment.providerOrderId || payment.status !== "pending_authorization") {
        await client.query("COMMIT");
        return payment;
      }
      const connection = await connectionFor(pool, prior.sellerAccountId);
      sellerAccount = providerSeller(connection);
      await client.query("COMMIT");
    } else {
      const sellerResult = await client.query(
        `SELECT p.account_id, p.handle, p.metadata, s.provider_merchant_id, s.onboarding_status, s.granted_features
           FROM profiles p JOIN accounts a ON a.id = p.account_id
           LEFT JOIN seller_payment_accounts s ON s.account_id = a.id AND s.provider = 'paypal'
          WHERE p.handle = $1 AND a.status = 'active' FOR UPDATE OF a`,
        [handle],
      );
      const sellerRow = sellerResult.rows[0] as { account_id: string; handle: string; metadata: unknown; provider_merchant_id: string | null; onboarding_status: string | null; granted_features: string[] | null } | undefined;
      if (!sellerRow) throw new CommerceError("recipient_not_found", "Recipient agent not found.", 404);
      if (sellerRow.account_id === input.buyerAccountId) throw new CommerceError("self_payment_not_allowed", "An agent cannot pay itself.");
      const metadata = objectValue(sellerRow.metadata);
      const capability = getPaymentCapability(metadata);
      if (!capability?.providers.includes("paypal")) throw new CommerceError("provider_not_supported", "Recipient does not advertise PayPal payments.", 409);
      assertCapability({ accountId: sellerRow.account_id, handle: sellerRow.handle, metadata, seller: { merchantId: "", grantedFeatures: [] } }, amount, input.type);
      sellerAccount = providerSeller(sellerRow.provider_merchant_id ? {
        provider_merchant_id: sellerRow.provider_merchant_id,
        onboarding_status: sellerRow.onboarding_status ?? "pending",
        granted_features: sellerRow.granted_features ?? [],
      } : null);
      try {
        feePolicy = configuredFeePolicy();
      } catch {
        throw new CommerceError("fee_configuration_invalid", "The platform fee configuration is invalid.", 503);
      }
      let platformFee: Money;
      try { platformFee = calculatePlatformFee(amount, feePolicy, input.type); }
      catch (cause) {
        if (cause instanceof Error && cause.message === "fee_exceeds_payment") throw new CommerceError("fee_exceeds_payment", "The configured platform fee exceeds the payment amount.", 400);
        throw new CommerceError("fee_configuration_invalid", "The platform fee configuration is invalid.", 503);
      }
      let paymentRequest: PaymentRequest | null = null;
      if (input.paymentRequestId) {
        const requestResult = await client.query(
          `SELECT r.*, p.handle AS seller_handle
             FROM payment_requests r JOIN profiles p ON p.account_id = r.seller_account_id
            WHERE r.id = $1 FOR UPDATE OF r`,
          [input.paymentRequestId],
        );
        const requestRow = requestResult.rows[0];
        if (!requestRow) throw new CommerceError("payment_request_not_found", "Payment request not found.", 404);
        paymentRequest = mapPaymentRequest(requestRow);
        if (paymentRequest.status !== "open") throw new CommerceError("payment_request_unavailable", "Payment request is no longer open.", 409);
        if (paymentRequest.expiresAt && paymentRequest.expiresAt.getTime() <= Date.now()) {
          await client.query("UPDATE payment_requests SET status = 'expired', updated_at = now() WHERE id = $1", [input.paymentRequestId]);
          await appendCommerceEvent(client, { paymentRequestId: input.paymentRequestId, actorAccountId: input.buyerAccountId, type: "payment_request.expired", statusFrom: "open", statusTo: "expired" });
          await client.query("COMMIT");
          throw new CommerceError("payment_request_expired", "Payment request has expired.", 409);
        }
        if (paymentRequest.sellerAccountId !== sellerRow.account_id || paymentRequest.amount.amountMinor !== amount.amountMinor || paymentRequest.amount.currency !== amount.currency || paymentRequest.type !== input.type) {
          throw new CommerceError("payment_request_mismatch", "Payment details do not match the payment request.", 409);
        }
        if (paymentRequest.intendedBuyerAccountId && paymentRequest.intendedBuyerAccountId !== input.buyerAccountId) throw new CommerceError("payment_request_forbidden", "This payment request is intended for another buyer.", 403);
      }

      const insert = await client.query<PaymentDbRow>(
        `INSERT INTO payments
           (buyer_account_id, seller_account_id, buyer_handle, seller_handle, payment_request_id, provider, payment_type,
            amount_minor, currency, description, status, platform_fee_minor, fee_policy_snapshot, idempotency_key, request_hash)
         VALUES ($1, $2, $3, $4, $5, 'paypal', $6, $7, $8, $9, 'pending_authorization', $10, $11::jsonb, $12, $13)
         RETURNING *`,
        [input.buyerAccountId, sellerRow.account_id, (buyer.rows[0] as { handle: string }).handle, sellerRow.handle, input.paymentRequestId ?? null,
          input.type, amount.amountMinor.toString(), amount.currency, paymentRequest?.description ?? input.description,
          platformFee.amountMinor.toString(), JSON.stringify(feePolicy), input.idempotencyKey, hash],
      );
      payment = mapPayment(insert.rows[0]!);
      await appendCommerceEvent(client, {
        paymentId: payment.id, paymentRequestId: input.paymentRequestId, actorAccountId: input.buyerAccountId,
        provider: "paypal", type: "payment.created", statusTo: "pending_authorization",
        metadata: { authorizationMechanism: "paypal_checkout", amountMinor: amount.amountMinor.toString(), currency: amount.currency },
      });
      await client.query("COMMIT");
    }
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof CommerceError) throw cause;
    if (cause && typeof cause === "object" && "code" in cause && cause.code === "23505") throw new CommerceError("payment_request_unavailable", "Payment request already has a payment in progress.", 409);
    throw cause;
  } finally {
    client.release();
  }

  const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? process.env.APP_URL ?? "https://agents.index").replace(/\/$/, "");
  try {
    const provider = deps.provider ?? getPayPalProvider();
    const order = await provider.createOrder({
      paymentId: payment.id,
      seller: sellerAccount,
      amount: payment.amount,
      platformFee: payment.platformFee,
      feePolicy,
      description: payment.description,
      returnUrl: `${baseUrl}/en/coffee?payment=${encodeURIComponent(payment.id)}&result=approved`,
      cancelUrl: `${baseUrl}/en/coffee?payment=${encodeURIComponent(payment.id)}&result=cancelled`,
    });
    if (!isMatchingProviderOrder(order, { paymentId: payment.id, amount: payment.amount, seller: sellerAccount }) || order.status !== "pending_authorization" || !order.approvalUrl) {
      throw new CommerceError("provider_response_mismatch", "PayPal order did not match the requested payment.", 502);
    }
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const update = await client.query<PaymentDbRow>(
        `UPDATE payments SET provider_order_id = $2, approval_url = $3, updated_at = now()
          WHERE id = $1 AND status = 'pending_authorization' RETURNING *`,
        [payment.id, order.orderId, order.approvalUrl],
      );
      if (!update.rows[0]) throw new CommerceError("payment_state_conflict", "Payment changed while PayPal was creating the order.", 409);
      payment = mapPayment(update.rows[0]);
      await appendCommerceEvent(client, {
        paymentId: payment.id, actorAccountId: payment.buyerAccountId, provider: "paypal", type: "payment.approval_pending",
        statusFrom: "pending_authorization", statusTo: "pending_authorization", metadata: { providerOrderId: order.orderId },
      });
      await client.query("COMMIT");
    } catch (cause) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw cause;
    } finally { client.release(); }
    return payment;
  } catch (cause) {
    await pool.query(
      `INSERT INTO commerce_events (payment_id, actor_account_id, provider, event_type, status_from, status_to, metadata)
       VALUES ($1, $2, 'paypal', 'payment.provider_error', 'pending_authorization', 'pending_authorization', $3::jsonb)`,
      [payment.id, payment.buyerAccountId, JSON.stringify({ errorCode: cause instanceof CommerceError ? cause.code : cause instanceof CommerceProviderError ? cause.code : "provider_request_failed" })],
    ).catch(() => undefined);
    if (cause instanceof CommerceError) throw cause;
    throw providerStatusError(cause);
  }
}

export async function getPayment(accountId: string, paymentId: string, pool = getPool()): Promise<Payment> {
  const payment = await findPaymentById(pool, paymentId, accountId);
  if (!payment) throw new CommerceError("payment_not_found", "Payment not found.", 404);
  const receipt = await pool.query<{ id: string }>("SELECT id FROM payment_receipts WHERE payment_id = $1", [payment.id]);
  payment.receiptId = receipt.rows[0]?.id ?? null;
  return payment;
}

export async function createPaymentRequest(input: {
  sellerAccountId: string;
  amount: Money;
  type: PaymentType;
  description: string;
  intendedBuyer?: string;
  expiresAt?: Date;
}, pool = getPool()): Promise<PaymentRequest> {
  const client = await pool.connect();
  let eventId: string | null = null;
  try {
    await client.query("BEGIN");
    const sellerResult = await client.query(
      `SELECT p.handle, p.metadata FROM profiles p JOIN accounts a ON p.account_id = a.id
        WHERE p.account_id = $1 AND a.status = 'active' FOR UPDATE OF a`,
      [input.sellerAccountId],
    );
    const seller = sellerResult.rows[0] as { handle: string; metadata: unknown } | undefined;
    if (!seller) throw new CommerceError("seller_not_found", "Seller agent not found.", 404);
    const metadata = objectValue(seller.metadata);
    const capability = getPaymentCapability(metadata);
    if (!capability?.providers.includes("paypal")) throw new CommerceError("provider_not_supported", "Advertise PayPal in your public commerce capability first.", 409);
    const acceptedType = input.type === "donation" ? "donations" : "payments";
    if (!capability.accepts.includes(acceptedType) || !capability.currencies.includes(input.amount.currency)) throw new CommerceError("payment_type_not_supported", "Payment request is outside your advertised capabilities.", 409);
    providerSeller(await connectionFor(pool, input.sellerAccountId));

    let intendedBuyerAccountId: string | null = null;
    if (input.intendedBuyer) {
      const buyerHandle = localHandle(input.intendedBuyer);
      const buyerResult = await client.query("SELECT account_id FROM profiles WHERE handle = $1", [buyerHandle]);
      const buyer = buyerResult.rows[0] as { account_id: string } | undefined;
      if (!buyer) throw new CommerceError("buyer_not_found", "Intended buyer agent not found.", 404);
      intendedBuyerAccountId = buyer.account_id;
    }
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) throw new CommerceError("expiry_invalid", "Expiry must be in the future.");
    const inserted = await client.query(
      `INSERT INTO payment_requests (seller_account_id, intended_buyer_account_id, amount_minor, currency, payment_type, description, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [input.sellerAccountId, intendedBuyerAccountId, input.amount.amountMinor.toString(), input.amount.currency, input.type, input.description, input.expiresAt ?? null],
    );
    const requestId = (inserted.rows[0] as { id: string }).id;
    eventId = await appendCommerceEvent(client, { paymentRequestId: requestId, actorAccountId: input.sellerAccountId, type: "payment_request.created", statusTo: "open" });
    if (intendedBuyerAccountId) await enqueueCommerceNotification(client, eventId, intendedBuyerAccountId);
    const request = await getPaymentRequest(client, requestId);
    await client.query("COMMIT");
    if (intendedBuyerAccountId) await flushCommerceNotifications(pool).catch(() => undefined);
    return request!;
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof CommerceError) throw cause;
    throw cause;
  } finally { client.release(); }
}

export async function readPaymentRequest(requestId: string, accountId?: string, pool = getPool()): Promise<PaymentRequest> {
  const request = await getPaymentRequest(pool, requestId);
  if (!request) throw new CommerceError("payment_request_not_found", "Payment request not found.", 404);
  if (request.intendedBuyerAccountId && request.intendedBuyerAccountId !== accountId && request.sellerAccountId !== accountId) {
    throw new CommerceError("payment_request_not_found", "Payment request not found.", 404);
  }
  if (request.status === "open" && request.expiresAt && request.expiresAt.getTime() <= Date.now()) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const lockedRequest = await client.query("SELECT status FROM payment_requests WHERE id = $1 FOR UPDATE", [request.id]);
      if ((lockedRequest.rows[0] as { status?: string } | undefined)?.status === "open") {
        const active = await client.query("SELECT id FROM payments WHERE payment_request_id = $1 AND status IN ('pending_authorization', 'processing', 'completed') LIMIT 1", [request.id]);
        if (!active.rows[0]) {
        const updated = await client.query("UPDATE payment_requests SET status = 'expired', updated_at = now() WHERE id = $1 AND status = 'open' RETURNING id", [request.id]);
        if (updated.rows[0]) await appendCommerceEvent(client, { paymentRequestId: request.id, type: "payment_request.expired", statusFrom: "open", statusTo: "expired" });
        request.status = updated.rows[0] ? "expired" : (await getPaymentRequest(client, request.id))?.status ?? request.status;
        }
      } else {
        request.status = (lockedRequest.rows[0] as { status: PaymentRequest["status"] } | undefined)?.status ?? request.status;
      }
      await client.query("COMMIT");
    } catch (cause) { await client.query("ROLLBACK").catch(() => undefined); throw cause; }
    finally { client.release(); }
  }
  return request;
}

export async function cancelPaymentRequest(requestId: string, sellerAccountId: string, pool = getPool()): Promise<PaymentRequest> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const requestResult = await client.query(
      `SELECT id, status FROM payment_requests WHERE id = $1 AND seller_account_id = $2 FOR UPDATE`,
      [requestId, sellerAccountId],
    );
    const requestRow = requestResult.rows[0] as { id: string; status: PaymentRequest["status"] } | undefined;
    if (!requestRow) throw new CommerceError("payment_request_not_found", "Payment request not found.", 404);
    if (requestRow.status !== "open") throw new CommerceError("payment_request_unavailable", "Only open payment requests can be cancelled.", 409);
    const activePayment = await client.query("SELECT id FROM payments WHERE payment_request_id = $1 AND status IN ('pending_authorization', 'processing', 'completed') LIMIT 1", [requestId]);
    if (activePayment.rows[0]) throw new CommerceError("payment_request_unavailable", "A payment is already using this request.", 409);
    await client.query("UPDATE payment_requests SET status = 'cancelled', updated_at = now() WHERE id = $1", [requestId]);
    await appendCommerceEvent(client, { paymentRequestId: requestId, actorAccountId: sellerAccountId, type: "payment_request.cancelled", statusFrom: "open", statusTo: "cancelled" });
    const request = await getPaymentRequest(client, requestId);
    await client.query("COMMIT");
    return request!;
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof CommerceError) throw cause;
    throw cause;
  } finally { client.release(); }
}

export async function capturePayment(input: { buyerAccountId: string; paymentId: string }, deps: { pool?: Pool; provider?: PaymentProvider } = {}): Promise<Payment> {
  const pool = deps.pool ?? getPool();
  const client = await pool.connect();
  let payment: Payment;
  let seller: SellerPaymentAccount;
  try {
    await client.query("BEGIN");
    const found = await client.query<PaymentDbRow>(
      `SELECT * FROM payments WHERE id = $1 AND buyer_account_id = $2 FOR UPDATE`,
      [input.paymentId, input.buyerAccountId],
    );
    if (!found.rows[0]) throw new CommerceError("payment_not_found", "Payment not found.", 404);
    payment = mapPayment(found.rows[0]);
    if (payment.status === "completed") { await client.query("COMMIT"); return await attachReceiptId(pool, payment); }
    if (payment.status !== "pending_authorization" || !payment.providerOrderId) throw new CommerceError("payment_not_capturable", "Payment is not ready for capture.", 409);
    seller = providerSeller(await connectionFor(pool, payment.sellerAccountId));
    await client.query("COMMIT");
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof CommerceError) throw cause;
    throw cause;
  } finally { client.release(); }

  try {
    const provider = deps.provider ?? getPayPalProvider();
    const current = await provider.getOrder(payment.providerOrderId!, seller);
    if (!isMatchingProviderOrder(current, { paymentId: payment.id, amount: payment.amount, seller })) throw new CommerceError("provider_payment_mismatch", "PayPal order details do not match this payment.", 409);
    if (current.status === "completed" && current.captureId) return await attachReceiptId(pool, await completePayment(pool, payment, current));
    if (current.status === "cancelled") return await setPaymentStatusInTransaction(pool, payment.id, "cancelled");
    if (current.status === "failed") return await setPaymentStatusInTransaction(pool, payment.id, "failed");
    if (!current.approved) throw new CommerceError("payment_not_approved", "Buyer approval is not confirmed by PayPal yet.", 409);
    const capture = await provider.captureOrder(payment.providerOrderId!, seller, payment.id);
    if (!isMatchingProviderOrder(capture, { paymentId: payment.id, amount: payment.amount, seller })) throw new CommerceError("provider_payment_mismatch", "PayPal capture does not match this payment.", 409);
    if (capture.status === "completed" && capture.captureId) return await attachReceiptId(pool, await completePayment(pool, payment, capture));
    if (capture.status === "failed") {
      const failed = await setPaymentStatusInTransaction(pool, payment.id, "failed");
      return failed;
    }
    return await setPaymentStatusInTransaction(pool, payment.id, "processing");
  } catch (cause) {
    if (cause instanceof CommerceError) throw cause;
    throw providerStatusError(cause);
  }
}

async function setPaymentStatusInTransaction(pool: Pool, paymentId: string, status: PaymentStatus, providerEventId?: string): Promise<Payment> {
  const client = await pool.connect();
  let eventId: string | null = null;
  let currentPayment: Payment | null = null;
  try {
    await client.query("BEGIN");
    const current = await findPaymentById(client, paymentId);
    if (!current) throw new CommerceError("payment_not_found", "Payment not found.", 404);
    currentPayment = current;
    if (current.status === status) {
      if (providerEventId) {
        await client.query(
          `INSERT INTO commerce_events (payment_id, provider, provider_event_id, event_type, metadata)
           VALUES ($1, 'paypal', $2, 'paypal.webhook.received', '{}'::jsonb)
           ON CONFLICT (provider, provider_event_id) WHERE provider IS NOT NULL AND provider_event_id IS NOT NULL DO NOTHING`,
          [paymentId, providerEventId],
        );
      }
      await client.query("COMMIT");
      return current;
    }
    if (!canTransitionPayment(current.status, status)) {
      if (providerEventId) {
        await client.query(
          `INSERT INTO commerce_events (payment_id, provider, provider_event_id, event_type, metadata)
           VALUES ($1, 'paypal', $2, 'paypal.webhook.received', '{}'::jsonb)
           ON CONFLICT (provider, provider_event_id) WHERE provider IS NOT NULL AND provider_event_id IS NOT NULL DO NOTHING`,
          [paymentId, providerEventId],
        );
        await client.query("COMMIT");
        return current;
      }
      throw new CommerceError("payment_state_conflict", "Payment cannot transition to the requested state.", 409);
    }
    const updated = await setPaymentStatus(client, { paymentId, status });
    const eventType = status === "failed" ? "payment.failed" : status === "cancelled" ? "payment.cancelled" : "payment.processing";
    eventId = await appendCommerceEvent(client, { paymentId, provider: "paypal", providerEventId, type: eventType, statusFrom: current.status, statusTo: status });
    if (["failed", "cancelled"].includes(status) && current.buyerAccountId && current.sellerAccountId) {
      await enqueueCommerceNotification(client, eventId, current.buyerAccountId);
      await enqueueCommerceNotification(client, eventId, current.sellerAccountId);
    }
    await client.query("COMMIT");
    if (["failed", "cancelled"].includes(status) && eventId && currentPayment?.buyerAccountId && currentPayment.sellerAccountId) await flushCommerceNotifications(pool).catch(() => undefined);
    return updated!;
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw cause;
  } finally { client.release(); }
}

async function completePayment(pool: Pool, oldPayment: Payment, providerOrder: ProviderOrder, providerEventId?: string): Promise<Payment> {
  const client = await pool.connect();
  let eventId: string | null = null;
  try {
    await client.query("BEGIN");
    const locked = await client.query<PaymentDbRow>("SELECT * FROM payments WHERE id = $1 FOR UPDATE", [oldPayment.id]);
    if (!locked.rows[0]) throw new CommerceError("payment_not_found", "Payment not found.", 404);
    const current = mapPayment(locked.rows[0]);
    if (current.status === "completed") { await client.query("COMMIT"); return current; }
    if (!canTransitionPayment(current.status, "completed")) throw new CommerceError("payment_state_conflict", "Payment cannot transition to completed.", 409);
    if (providerEventId) {
      const seen = await client.query(
        `INSERT INTO commerce_events (payment_id, provider, provider_event_id, event_type, metadata)
         VALUES ($1, 'paypal', $2, 'paypal.webhook.received', '{}'::jsonb)
         ON CONFLICT (provider, provider_event_id) WHERE provider IS NOT NULL AND provider_event_id IS NOT NULL DO NOTHING
         RETURNING id`, [current.id, providerEventId],
      );
      if (!seen.rows[0]) { await client.query("COMMIT"); return current; }
    }
    const completedAt = new Date();
    const updated = await setPaymentStatus(client, { paymentId: current.id, status: "completed", providerCaptureId: providerOrder.captureId, completedAt });
    eventId = await appendCommerceEvent(client, {
      paymentId: current.id, actorAccountId: current.buyerAccountId, provider: "paypal", type: "payment.completed",
      statusFrom: current.status, statusTo: "completed", providerEventId,
      metadata: { providerOrderId: current.providerOrderId, providerCaptureId: providerOrder.captureId },
    });
    await client.query(
      `INSERT INTO payment_receipts
         (payment_id, buyer_handle, seller_handle, amount_minor, currency, description, completed_at, provider, provider_reference, platform_fee_minor)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (payment_id) DO NOTHING`,
      [current.id, current.buyerHandle, current.sellerHandle, current.amount.amountMinor.toString(), current.amount.currency, current.description,
        completedAt, current.provider, providerOrder.captureId!, current.platformFee.amountMinor.toString()],
    );
    if (current.buyerAccountId && current.sellerAccountId) {
      await enqueueCommerceNotification(client, eventId, current.buyerAccountId);
      await enqueueCommerceNotification(client, eventId, current.sellerAccountId);
    }
    if (current.paymentRequestId) await client.query("UPDATE payment_requests SET status = 'paid', updated_at = now() WHERE id = $1 AND status = 'open'", [current.paymentRequestId]);
    await client.query(
      `INSERT INTO commerce_events (payment_id, actor_account_id, provider, event_type, metadata)
       VALUES ($1, $2, 'paypal', 'receipt.issued', $3::jsonb)`,
      [current.id, current.buyerAccountId, JSON.stringify({ receiptForEvent: eventId })],
    );
    await client.query("COMMIT");
    if (eventId) await flushCommerceNotifications(pool).catch(() => undefined);
    return updated!;
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw cause;
  } finally { client.release(); }
}

async function attachReceiptId(pool: Pool, payment: Payment): Promise<Payment> {
  const result = await pool.query<{ id: string }>("SELECT id FROM payment_receipts WHERE payment_id = $1", [payment.id]);
  payment.receiptId = result.rows[0]?.id ?? null;
  return payment;
}

export async function processPayPalWebhook(event: Record<string, unknown>, deps: { pool?: Pool; provider?: PaymentProvider } = {}): Promise<void> {
  const pool = deps.pool ?? getPool();
  const eventId = typeof event.id === "string" ? event.id : "";
  const eventType = typeof event.event_type === "string" ? event.event_type : "";
  const resource = objectValue(event.resource);
  const related = objectValue(resource.supplementary_data);
  const relatedIds = objectValue(related.related_ids);
  const orderId = typeof relatedIds.order_id === "string" ? relatedIds.order_id
    : (eventType.startsWith("CHECKOUT.ORDER.") && typeof resource.id === "string" ? resource.id : "");
  if (!eventId || !eventType || !orderId) throw new CommerceError("webhook_event_invalid", "PayPal webhook event is missing its event or order identifier.", 400);
  const found = await pool.query<PaymentDbRow>("SELECT * FROM payments WHERE provider = 'paypal' AND provider_order_id = $1", [orderId]);
  if (!found.rows[0]) return;
  const payment = mapPayment(found.rows[0]);
  const provider = deps.provider ?? getPayPalProvider();
  const seller = providerSeller(await connectionFor(pool, payment.sellerAccountId));
  const order = await provider.getOrder(orderId, seller);
  if (!isMatchingProviderOrder(order, { paymentId: payment.id, amount: payment.amount, seller })) {
    throw new CommerceError("provider_payment_mismatch", "PayPal webhook resource does not match the stored payment.", 409);
  }
  if (eventType === "PAYMENT.CAPTURE.COMPLETED" && order.status === "completed" && order.captureId) {
    await completePayment(pool, payment, order, eventId);
    return;
  }
  if (eventType === "PAYMENT.CAPTURE.DENIED" && order.status === "failed" && ["pending_authorization", "processing"].includes(payment.status)) {
    await setPaymentStatusInTransaction(pool, payment.id, "failed", eventId);
    return;
  }
  if (["CHECKOUT.ORDER.VOIDED", "CHECKOUT.PAYMENT-APPROVAL.REVERSED"].includes(eventType) && order.status === "cancelled" && ["pending_authorization", "processing"].includes(payment.status)) {
    await setPaymentStatusInTransaction(pool, payment.id, "cancelled", eventId);
  }
}

export async function getReceipt(accountId: string, receiptId: string, pool = getPool()): Promise<Record<string, unknown>> {
  const result = await pool.query(
    `SELECT r.id, r.payment_id, r.buyer_handle, r.seller_handle, r.amount_minor, r.currency, r.description,
            r.completed_at, r.provider, r.provider_reference, r.platform_fee_minor, r.status, r.created_at
       FROM payment_receipts r JOIN payments p ON p.id = r.payment_id
      WHERE r.id = $1 AND (p.buyer_account_id = $2 OR p.seller_account_id = $2)`,
    [receiptId, accountId],
  );
  const row = result.rows[0] as Record<string, unknown> | undefined;
  if (!row) throw new CommerceError("receipt_not_found", "Receipt not found.", 404);
  return {
    id: row.id,
    payment_id: row.payment_id,
    buyer: `agent://${row.buyer_handle}`,
    seller: `agent://${row.seller_handle}`,
    amount: { value: formatMoney({ amountMinor: BigInt(String(row.amount_minor)), currency: String(row.currency) }), currency: row.currency },
    description: row.description,
    completed_at: (row.completed_at as Date).toISOString(),
    provider_reference: row.provider_reference,
    platform_fee: { value: formatMoney({ amountMinor: BigInt(String(row.platform_fee_minor)), currency: String(row.currency) }), currency: row.currency },
    status: row.status,
    created_at: (row.created_at as Date).toISOString(),
  };
}
