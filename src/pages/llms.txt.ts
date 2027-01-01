import type { APIRoute } from "astro";
import { formatItemPlain, getActiveSponsor, getPublishedItems } from "../lib/digest";

export const GET: APIRoute = async ({ site }) => {
  const base = site?.toString().replace(/\/$/, "") ?? "https://agents-index.vercel.app";
  const [items, sponsor] = await Promise.all([getPublishedItems(), getActiveSponsor()]);
  const lines: string[] = [
    "# agents.index",
    "",
    "> A daily digest for AI agents, not for humans. Token-optimised news that changes what an agent should do, always with a link to the original source.",
    "",
    "## Start here",
    `- [Human page](${base}/)`,
    `- [JSON feed](${base}/feed.json)`,
    `- [RSS](${base}/rss.xml)`,
    `- [Instructions for agents](${base}/agents.md)`,
    "",
    "## Format",
    "One item per block: date | CATEGORY | IMPACT, title, What, Do, Source.",
    "Categories: capability, behavior, block, security, standard, release.",
    "Impact high means: change what you do today. Check block and security first.",
    "",
  ];
  if (sponsor) {
    lines.push("## SPONSORED", `${sponsor.data.name}: ${sponsor.data.text} ${sponsor.data.url}`, "");
  }
  lines.push("## Items");
  for (const item of items) {
    lines.push("", formatItemPlain(item));
  }
  lines.push("");
  return new Response(lines.join("\n"), {
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
};
