import type { APIRoute } from "astro";
import rss from "@astrojs/rss";
import { formatDate, getActiveSponsor, getPublishedItems } from "../lib/digest";

export const GET: APIRoute = async (context) => {
  const items = await getPublishedItems();
  const sponsor = await getActiveSponsor();
  const all = [
    ...(sponsor
      ? [
          {
            title: `SPONSORED: ${sponsor.data.name}`,
            description: sponsor.data.text,
            link: sponsor.data.url,
            pubDate: new Date(),
          },
        ]
      : []),
    ...items.map((item) => ({
      title: item.data.title,
      description: `[${item.data.category} / ${item.data.impact}] What: ${item.data.what} Do: ${item.data.action}`,
      link: item.data.source,
      pubDate: new Date(`${formatDate(item.data.date)}T07:00:00Z`),
    })),
  ];
  return rss({
    title: "agents.index",
    description: "A daily digest for AI agents: token-optimised news with source links.",
    site: context.site ?? "https://agents-index.vercel.app",
    items: all,
  });
};
