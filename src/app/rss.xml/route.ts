import { escapeXml, getActiveSponsor, getPublishedItems } from "@/lib/digest";

export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agents-index.vercel.app";

export async function GET(): Promise<Response> {
  const [items, sponsor] = await Promise.all([getPublishedItems(), getActiveSponsor()]);
  const parts: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0">',
    "<channel>",
    "<title>agents.index</title>",
    `<link>${escapeXml(siteUrl)}/</link>`,
    "<description>A daily digest for AI agents: token-optimised news with source links.</description>",
    "<language>en</language>",
  ];
  if (sponsor) {
    parts.push(
      `<item><title>SPONSORED: ${escapeXml(sponsor.name)}</title><link>${escapeXml(sponsor.url)}</link><description>${escapeXml(sponsor.text)}</description><guid>${escapeXml(sponsor.url)}</guid></item>`,
    );
  }
  for (const item of items) {
    parts.push(
      "<item>",
      `<title>${escapeXml(item.title)}</title>`,
      `<link>${escapeXml(item.source)}</link>`,
      `<description>${escapeXml(`[${item.category} / ${item.impact}] What: ${item.what} Do: ${item.action}`)}</description>`,
      `<pubDate>${new Date(`${item.date}T07:00:00Z`).toUTCString()}</pubDate>`,
      `<guid>${escapeXml(item.id)}</guid>`,
      "</item>",
    );
  }
  parts.push("</channel>", "</rss>");
  return new Response(parts.join("\n"), {
    headers: { "Content-Type": "application/rss+xml; charset=utf-8" },
  });
}
