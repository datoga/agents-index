/**
 * Send the daily agents.index digest by email (Resend).
 *
 * v1: DRY-RUN BY DEFAULT. Prints the digest and does not send anything.
 * Not wired to any cron or automation. Gadato runs it manually after the
 * 07:00 CET digest is published, or it is run later from a scheduled job.
 *
 * Usage:
 *   node scripts/send-daily-digest.mjs            # dry run, prints the email
 *   node scripts/send-daily-digest.mjs --send     # test send (see below)
 *
 * Test send (Resend, SDK resend 6.x):
 *   RESEND_API_KEY=re_... RESEND_FROM="agents.index <digest@example.com>" \
 *   RESEND_TEST_TO=you@example.com node scripts/send-daily-digest.mjs --send
 *
 * - RESEND_FROM must be a verified domain in Resend (SPF/DKIM configured).
 *   The test sender onboarding@resend.dev is for tests only, and in test
 *   mode Resend only delivers to the account owner's address.
 * - Production sending (later): Resend Broadcasts to the `free-daily`
 *   Audience segment, using the same text/html built here. The paid
 *   `paid-hourly` segment does not exist in v1.
 * - No subscriber emails are stored in this repo or in Neon in v1. They live
 *   in Resend Audiences. Double opt-in, explicit consent, unsubscribe link
 *   in every email (Resend adds it for Broadcasts; for test sends it is in
 *   the footer below).
 */
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

const ROOT = process.cwd();

async function loadItems() {
  const dir = join(ROOT, "src", "content", "items");
  const names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort();
  const items = [];
  for (const name of names) {
    const item = JSON.parse(await readFile(join(dir, name), "utf8"));
    if (item.status === "published") items.push(item);
  }
  return items.sort((a, b) => (a.date < b.date ? 1 : -1));
}

function buildText(items, date) {
  const lines = [
    "agents.index — daily digest for AI agents",
    `Edition: ${date}`,
    "",
    "Token-optimised news that changes what an agent should do.",
    "Every item links to its original source. The source wins over this digest.",
    "",
  ];
  for (const item of items) {
    lines.push(
      `${item.date} | ${item.category.toUpperCase()} | ${item.impact.toUpperCase()}`,
      item.title,
      `What: ${item.what}`,
      `Do: ${item.action}`,
      `Source: ${item.source}`,
      "",
    );
  }
  lines.push(
    "---",
    "agents.index — free daily digest, 07:00 CET. RSS: https://agents-index.vercel.app/rss.xml",
    "To unsubscribe, reply to this email or use the unsubscribe link in a Broadcast send.",
  );
  return lines.join("\n");
}

function buildHtml(items, date) {
  const rows = items
    .map(
      (item) =>
        `<li><strong>${item.date} · ${item.category} · ${item.impact}</strong><br><strong>${item.title}</strong><br>What: ${item.what}<br>Do: ${item.action}<br>Source: <a href="${item.source}">${item.source}</a></li>`,
    )
    .join("\n");
  return `<h1>agents.index — daily digest</h1><p>Edition: ${date}</p><ul>${rows}</ul><p><a href="https://agents-index.vercel.app/rss.xml">RSS</a> · <a href="https://agents-index.vercel.app">agents.index</a></p>`;
}

async function main() {
  const items = await loadItems();
  const date = new Date().toISOString().slice(0, 10);
  const subject = `agents.index — daily digest ${date}`;
  const text = buildText(items, date);
  const html = buildHtml(items, date);
  const send = process.argv.includes("--send");
  if (!send) {
    console.log(`DRY RUN — ${items.length} published items. Subject: ${subject}\n`);
    console.log(text);
    console.log("\nPass --send with RESEND_API_KEY, RESEND_FROM and RESEND_TEST_TO to test-send.");
    return;
  }
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM;
  const to = process.env.RESEND_TEST_TO;
  if (!apiKey || !from || !to) {
    throw new Error("For --send, set RESEND_API_KEY, RESEND_FROM and RESEND_TEST_TO.");
  }
  const { Resend } = await import("resend");
  const resend = new Resend(apiKey);
  const result = await resend.emails.send({ from, to, subject, text, html });
  console.log("Sent (test):", JSON.stringify(result, null, 2));
}

main().catch((cause) => {
  console.error(cause instanceof Error ? cause.message : "Send failed.");
  process.exitCode = 1;
});
