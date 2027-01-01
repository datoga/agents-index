import { formatItemPlain, getActiveSponsor, getPublishedItems } from "@/lib/digest";

export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agents-index.vercel.app";

export async function GET(): Promise<Response> {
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
    `- Human page: ${siteUrl}/`,
    `- Plain text: ${siteUrl}/llms.txt`,
    `- JSON: ${siteUrl}/feed.json`,
    `- RSS: ${siteUrl}/rss.xml`,
    "",
  ];
  if (sponsor) {
    lines.push("## SPONSORED", `${sponsor.name}: ${sponsor.text} ${sponsor.url}`, "");
  }
  lines.push("## Latest items");
  for (const item of items) {
    lines.push("", formatItemPlain(item));
  }
  lines.push("");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}
