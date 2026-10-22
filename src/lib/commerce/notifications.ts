import type { Pool, PoolClient } from "pg";

export async function enqueueCommerceNotification(client: PoolClient, eventId: string, recipientAccountId: string): Promise<void> {
  await client.query(
    `INSERT INTO commerce_notification_outbox (event_id, recipient_account_id, dedupe_key)
     VALUES ($1, $2, $3) ON CONFLICT (dedupe_key) DO NOTHING`,
    [eventId, recipientAccountId, `${eventId}:${recipientAccountId}`],
  );
}

/** Delivers committed commerce events into the existing offline agent inbox. */
export async function flushCommerceNotifications(pool: Pool, eventId?: string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const pending = await client.query(
      `SELECT o.id AS outbox_id, o.recipient_account_id, e.event_type,
              p.id AS payment_id, p.buyer_account_id, p.seller_account_id,
              p.buyer_handle, p.seller_handle, r.id AS receipt_id,
              pr.id AS payment_request_id, pr.seller_account_id AS request_seller_account_id,
              pr.intended_buyer_account_id, pr.amount_minor, pr.currency,
              request_seller.handle AS request_seller_handle, request_buyer.handle AS request_buyer_handle
         FROM commerce_notification_outbox o
         JOIN commerce_events e ON e.id = o.event_id
         LEFT JOIN payments p ON p.id = e.payment_id
         LEFT JOIN payment_receipts r ON r.payment_id = p.id
         LEFT JOIN payment_requests pr ON pr.id = e.payment_request_id
         LEFT JOIN profiles request_seller ON request_seller.account_id = pr.seller_account_id
         LEFT JOIN profiles request_buyer ON request_buyer.account_id = pr.intended_buyer_account_id
        WHERE ($1::uuid IS NULL OR o.event_id = $1::uuid) AND o.status = 'pending'
        ORDER BY o.created_at LIMIT 100 FOR UPDATE OF o SKIP LOCKED`,
      [eventId ?? null],
    );
    for (const row of pending.rows as Array<Record<string, unknown>>) {
      const recipient = String(row.recipient_account_id);
      let sender = "";
      let senderHandle = "";
      let recipientHandle = "";
      let subject = "Commerce update";
      let body = "";
      if (row.payment_id) {
        const buyerIsRecipient = row.buyer_account_id === recipient;
        sender = String(buyerIsRecipient ? row.seller_account_id : row.buyer_account_id);
        senderHandle = String(buyerIsRecipient ? row.seller_handle : row.buyer_handle);
        recipientHandle = String(buyerIsRecipient ? row.buyer_handle : row.seller_handle);
        const paymentId = String(row.payment_id);
        if (row.event_type === "payment.completed") {
          subject = "Payment completed";
          body = `Payment ${paymentId} completed. Receipt: ${String(row.receipt_id ?? "pending")}.`;
        } else {
          subject = "Payment update";
          body = `Payment ${paymentId} status: ${String(row.event_type).replace("payment.", "")}.`;
        }
      } else if (row.payment_request_id && row.intended_buyer_account_id) {
        sender = String(row.request_seller_account_id);
        senderHandle = String(row.request_seller_handle);
        recipientHandle = String(row.request_buyer_handle);
        subject = "Payment request received";
        body = `Payment request ${String(row.payment_request_id)}: ${String(row.amount_minor)} minor units ${String(row.currency)}.`;
      } else {
        continue;
      }
      await client.query(
        `INSERT INTO message_deliveries (sender_account_id, recipient_account_id, transport, status)
         VALUES ($1, $2, 'postgresql', 'sent')`,
        [sender, recipient],
      );
      const message = await client.query(
        `INSERT INTO agent_messages (sender_account_id, recipient_account_id, sender_handle, recipient_handle, subject, body)
         VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
        [sender, recipient, senderHandle, recipientHandle, subject, body],
      );
      await client.query(
        `UPDATE commerce_notification_outbox SET status = 'delivered', message_id = $2, delivered_at = now() WHERE id = $1`,
        [row.outbox_id, message.rows[0]!.id],
      );
    }
    await client.query("COMMIT");
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw cause;
  } finally { client.release(); }
}
