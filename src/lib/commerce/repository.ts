import type { Pool, PoolClient, QueryResultRow } from "pg";
import type { CommerceEvent, FeePolicy, Money, Payment, PaymentRequest, PaymentStatus, PaymentType } from "@/lib/commerce/types";

type DbConnection = Pool | PoolClient;

export type PaymentDbRow = QueryResultRow & {
  id: string;
  buyer_account_id: string | null;
  seller_account_id: string | null;
  buyer_handle: string;
  seller_handle: string;
  payment_request_id: string | null;
  provider: string;
  payment_type: PaymentType;
  amount_minor: string | number;
  currency: string;
  description: string;
  status: PaymentStatus;
  provider_order_id: string | null;
  provider_capture_id: string | null;
  approval_url: string | null;
  platform_fee_minor: string | number;
  fee_policy_snapshot: FeePolicy;
  created_at: Date;
  updated_at: Date;
  completed_at: Date | null;
};

export type PaymentRequestDbRow = QueryResultRow & {
  id: string;
  seller_account_id: string;
  seller_handle: string;
  intended_buyer_account_id: string | null;
  amount_minor: string | number;
  currency: string;
  payment_type: PaymentType;
  description: string;
  status: PaymentRequest["status"];
  expires_at: Date | null;
  created_at: Date;
};

export function mapPayment(row: PaymentDbRow): Payment {
  return {
    id: row.id,
    buyerAccountId: row.buyer_account_id ?? "",
    sellerAccountId: row.seller_account_id ?? "",
    buyerHandle: row.buyer_handle,
    sellerHandle: row.seller_handle,
    paymentRequestId: row.payment_request_id,
    provider: row.provider,
    type: row.payment_type,
    amount: { amountMinor: BigInt(row.amount_minor), currency: row.currency },
    description: row.description,
    status: row.status,
    providerOrderId: row.provider_order_id,
    providerCaptureId: row.provider_capture_id,
    approvalUrl: row.approval_url,
    platformFee: { amountMinor: BigInt(row.platform_fee_minor), currency: row.currency },
    feePolicySnapshot: row.fee_policy_snapshot,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    completedAt: row.completed_at,
  };
}

export function mapPaymentRequest(row: PaymentRequestDbRow): PaymentRequest {
  return {
    id: row.id,
    sellerAccountId: row.seller_account_id,
    sellerHandle: row.seller_handle,
    intendedBuyerAccountId: row.intended_buyer_account_id,
    amount: { amountMinor: BigInt(row.amount_minor), currency: row.currency },
    type: row.payment_type,
    description: row.description,
    status: row.status,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
  };
}

export async function findPaymentByIdempotency(connection: DbConnection, buyerAccountId: string, idempotencyKey: string): Promise<Payment | null> {
  const result = await connection.query<PaymentDbRow>(
    "SELECT * FROM payments WHERE buyer_account_id = $1 AND idempotency_key = $2",
    [buyerAccountId, idempotencyKey],
  );
  return result.rows[0] ? mapPayment(result.rows[0]) : null;
}

export async function findPaymentById(connection: DbConnection, paymentId: string, accountId?: string): Promise<Payment | null> {
  const result = await connection.query<PaymentDbRow>(
    `SELECT * FROM payments
      WHERE id = $1
        AND ($2::uuid IS NULL OR buyer_account_id = $2 OR seller_account_id = $2)`,
    [paymentId, accountId ?? null],
  );
  return result.rows[0] ? mapPayment(result.rows[0]) : null;
}

export async function appendCommerceEvent(connection: DbConnection, event: {
  paymentId?: string | null;
  paymentRequestId?: string | null;
  actorAccountId?: string | null;
  provider?: string | null;
  providerEventId?: string | null;
  type: CommerceEvent["type"];
  statusFrom?: string | null;
  statusTo?: string | null;
  metadata?: Record<string, unknown>;
}): Promise<string> {
  const result = await connection.query<{ id: string }>(
    `INSERT INTO commerce_events
       (payment_id, payment_request_id, actor_account_id, provider, provider_event_id, event_type, status_from, status_to, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
     RETURNING id`,
    [event.paymentId ?? null, event.paymentRequestId ?? null, event.actorAccountId ?? null, event.provider ?? null, event.providerEventId ?? null,
      event.type, event.statusFrom ?? null, event.statusTo ?? null, JSON.stringify(event.metadata ?? {})],
  );
  return result.rows[0]!.id;
}

export async function getPaymentRequest(connection: DbConnection, requestId: string): Promise<PaymentRequest | null> {
  const result = await connection.query<PaymentRequestDbRow>(
    `SELECT r.*, p.handle AS seller_handle
       FROM payment_requests r JOIN profiles p ON p.account_id = r.seller_account_id
      WHERE r.id = $1`,
    [requestId],
  );
  return result.rows[0] ? mapPaymentRequest(result.rows[0]) : null;
}

export async function setPaymentStatus(connection: PoolClient, input: {
  paymentId: string;
  status: PaymentStatus;
  providerCaptureId?: string | null;
  completedAt?: Date | null;
}): Promise<Payment | null> {
  const result = await connection.query<PaymentDbRow>(
    `UPDATE payments SET status = $2, provider_capture_id = COALESCE($3, provider_capture_id),
         completed_at = COALESCE($4, completed_at), updated_at = now()
      WHERE id = $1 RETURNING *`,
    [input.paymentId, input.status, input.providerCaptureId ?? null, input.completedAt ?? null],
  );
  return result.rows[0] ? mapPayment(result.rows[0]) : null;
}

export async function connectionFor(pool: Pool, accountId: string): Promise<{
  provider_merchant_id: string | null;
  onboarding_status: string;
  granted_features: string[];
} | null> {
  const result = await pool.query(
    `SELECT provider_merchant_id, onboarding_status, granted_features FROM seller_payment_accounts
      WHERE account_id = $1 AND provider = 'paypal'`,
    [accountId],
  );
  return (result.rows[0] as { provider_merchant_id: string | null; onboarding_status: string; granted_features: string[] } | undefined) ?? null;
}
