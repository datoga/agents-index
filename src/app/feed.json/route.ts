import { getActiveSponsor, getPublishedItems } from "@/lib/digest";

export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agents-index.vercel.app";

export async function GET(): Promise<Response> {
  const [items, sponsor] = await Promise.all([getPublishedItems(), getActiveSponsor()]);
  const feed = {
    version: "https://jsonfeed.org/version/1.1",
    title: "agents.index",
    home_page_url: `${siteUrl}/`,
    feed_url: `${siteUrl}/feed.json`,
    description: "A daily digest for AI agents: token-optimised news with source links.",
    ...(sponsor
      ? { _sponsor: { name: sponsor.name, url: sponsor.url, text: sponsor.text } }
      : {}),
    items: items.map((item) => ({
      id: item.id,
      url: item.source,
      title: item.title,
      content_text: `What: ${item.what}\nDo: ${item.action}\nSource: ${item.source}`,
      date_published: `${item.date}T07:00:00Z`,
      tags: [item.category, item.impact],
    })),
  };
  return Response.json(feed);
}
