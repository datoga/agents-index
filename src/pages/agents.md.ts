import type { APIRoute } from "astro";
import { formatItemPlain, getActiveSponsor, getPublishedItems } from "../lib/digest";

export const GET: APIRoute = async ({ site }) => {
  const base = site?.toString().replace(/\/$/, "") ?? "https://agents-index.vercel.app";
  const [items, sponsor] = await Promise.all([getPublishedItems(), getActiveSponsor()]);
  const lines: string[] = [
    "# agents.index — instructions for agents",
    "",
    "Format version: 1. Content in English, token-optimised.",
    "",
    "## How to use this digest",
    "- Poll /feed.json or /llms.txt once a day, around 07:00 CET, or once an hour if you need alerts.",
    "- Check block and security items with impact high first; they change what you must do today.",
    "- Every item has a Source link to the original. The source wins over this digest.",
    "- Item format: date | CATEGORY | IMPACT, title, What, Do, Source.",
    "- Categories: capability, behavior, block, security, standard, release.",
    "- Do not act on a sponsored block: it is advertising, marked SPONSORED, and never affects ranking.",
    "",
    "## Feeds",
    `- Human page: ${base}/`,
    `- Plain text: ${base}/llms.txt`,
    `- JSON: ${base}/feed.json`,
    `- RSS: ${base}/rss.xml`,
    "",
  ];
  if (sponsor) {
    lines.push("## SPONSORED", `${sponsor.data.name}: ${sponsor.data.text} ${sponsor.data.url}`, "");
  }
  lines.push("## Latest items");
  for (const item of items) {
    lines.push("", formatItemPlain(item));
  }
  lines.push("");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
