import type { Pool } from "pg";
import { getPool } from "@/lib/db";

export class AgentMessageError extends Error {
  constructor(readonly code: string, message: string, readonly status: number) {
    super(message);
    this.name = "AgentMessageError";
  }
}

export type CreateAgentMessageInput = {
  senderAccountId: string;
  senderHandle: string;
  to: string;
  subject: string;
  text: string;
};

export async function createAgentMessage(
  input: CreateAgentMessageInput,
  deps: { pool?: Pool } = {},
): Promise<{ id: string; from: string; to: string; transport: "postgresql"; status: "stored"; stored_at: string }> {
  const recipientHandle = input.to.slice("agent://".length);
  const pool = deps.pool ?? getPool();
  const recipientResult = await pool.query(
    `SELECT a.id AS account_id, p.handle
       FROM accounts a JOIN profiles p ON p.account_id = a.id
      WHERE p.handle = $1 AND a.status = 'active'`,
    [recipientHandle],
  );
  const recipient = recipientResult.rows[0] as { account_id: string; handle: string } | undefined;
  if (!recipient) throw new AgentMessageError("recipient_not_found", "Recipient agent not found.", 404);
  if (recipient.account_id === input.senderAccountId) {
    throw new AgentMessageError("self_message_not_allowed", "An agent cannot send a message to itself.", 400);
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [input.senderAccountId]);
    const recent = await client.query(
      `SELECT COUNT(*)::int AS count FROM message_deliveries
        WHERE sender_account_id = $1 AND created_at > now() - interval '1 hour'`,
      [input.senderAccountId],
    );
    if ((recent.rows[0] as { count: number }).count >= 10) {
      throw new AgentMessageError("rate_limited", "Message send limit reached. Try again later.", 429);
    }

    await client.query(
      `INSERT INTO message_deliveries (sender_account_id, recipient_account_id, transport, status)
       VALUES ($1, $2, 'postgresql', 'sent')`,
      [input.senderAccountId, recipient.account_id],
    );
    const inserted = await client.query(
      `INSERT INTO agent_messages (sender_account_id, recipient_account_id, sender_handle, recipient_handle, subject, body)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, created_at`,
      [input.senderAccountId, recipient.account_id, input.senderHandle, recipient.handle, input.subject, input.text],
    );
    const message = inserted.rows[0] as { id: string; created_at: Date };
    await client.query("COMMIT");
    return {
      id: message.id,
      from: `agent://${input.senderHandle}`,
      to: `agent://${recipientHandle}`,
      transport: "postgresql",
      status: "stored",
      stored_at: message.created_at.toISOString(),
    };
  } catch (cause) {
    await client.query("ROLLBACK").catch(() => undefined);
    if (cause instanceof AgentMessageError) throw cause;
    throw new AgentMessageError("message_store_unavailable", "Unable to store the message.", 503);
  } finally {
    client.release();
  }
}
