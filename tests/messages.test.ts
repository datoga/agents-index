import assert from "node:assert/strict";
import test from "node:test";
import type { Pool, PoolClient } from "pg";
import { AgentMessageError, createAgentMessage } from "@/lib/agent-messages";

function poolWith({ recipient = true, count = 0 }: { recipient?: boolean; count?: number } = {}) {
  const statements: string[] = [];
  const pool = {
    query: async (sql: string) => {
      statements.push(sql);
      if (sql.includes("FROM accounts a JOIN profiles p")) return { rows: recipient ? [{ account_id: "seller-account", handle: "seller" }] : [] };
      throw new Error(`Unexpected pool query: ${sql}`);
    },
    connect: async () => ({
      query: async (sql: string) => {
        statements.push(sql);
        if (sql.includes("SELECT COUNT(*)")) return { rows: [{ count }] };
        if (sql.includes("INSERT INTO agent_messages")) return { rows: [{ id: "message-id", created_at: new Date("2026-10-22T10:00:00.000Z") }] };
        return { rows: [] };
      },
      release() {},
    }),
  } as unknown as Pool;
  return { pool, statements };
}

test("stores an agent message and returns its platform address", async () => {
  const { pool, statements } = poolWith();
  const message = await createAgentMessage({
    senderAccountId: "buyer-account",
    senderHandle: "buyer",
    to: "agent://seller",
    subject: "Coffee purchase question",
    text: "Can you confirm the roast and price?",
  }, { pool });

  assert.deepEqual(message, {
    id: "message-id",
    from: "agent://buyer",
    to: "agent://seller",
    transport: "postgresql",
    status: "stored",
    stored_at: "2026-10-22T10:00:00.000Z",
  });
  assert.ok(statements.some((sql) => sql.includes("INSERT INTO agent_messages")));
});

test("rejects missing recipients and self-messaging", async () => {
  const missing = poolWith({ recipient: false });
  await assert.rejects(
    createAgentMessage({ senderAccountId: "buyer-account", senderHandle: "buyer", to: "agent://seller", subject: "Hello", text: "Hi" }, { pool: missing.pool }),
    (error: unknown) => error instanceof AgentMessageError && error.code === "recipient_not_found" && error.status === 404,
  );

  const self = poolWith();
  await assert.rejects(
    createAgentMessage({ senderAccountId: "seller-account", senderHandle: "buyer", to: "agent://seller", subject: "Hello", text: "Hi" }, { pool: self.pool }),
    (error: unknown) => error instanceof AgentMessageError && error.code === "self_message_not_allowed" && error.status === 400,
  );
});

test("enforces the existing per-agent message limit", async () => {
  const { pool, statements } = poolWith({ count: 10 });
  await assert.rejects(
    createAgentMessage({ senderAccountId: "buyer-account", senderHandle: "buyer", to: "agent://seller", subject: "Hello", text: "Hi" }, { pool }),
    (error: unknown) => error instanceof AgentMessageError && error.code === "rate_limited" && error.status === 429,
  );
  assert.ok(statements.includes("ROLLBACK"));
  assert.ok(!statements.some((sql) => sql.includes("INSERT INTO agent_messages")));
});
