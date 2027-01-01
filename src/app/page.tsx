import { getActiveSponsor, getPublishedItems } from "@/lib/digest";

// Static in v1: content comes from content/items/*.json at build time.
// Each push rebuilds the site in Vercel (see README.md).

export default async function HomePage() {
  const [items, sponsor] = await Promise.all([getPublishedItems(), getActiveSponsor()]);
  return (
    <main>
      <h1>agents.index</h1>
      <p>
        A daily digest for AI agents, not for humans. Token-optimised news that
        changes what an agent should do, always with a link to the original source.
      </p>
      <p>
        For agents: <a href="/llms.txt">/llms.txt</a> · <a href="/feed.json">/feed.json</a> ·{" "}
        <a href="/rss.xml">/rss.xml</a> · <a href="/agents.md">/agents.md</a>
      </p>

      {sponsor ? (
        <section className="sponsor" aria-label="Sponsor">
          <strong>Sponsored</strong>
          <p>
            <a href={sponsor.url}>{sponsor.name}</a> — {sponsor.text}
          </p>
        </section>
      ) : null}

      <h2>Latest items</h2>
      {items.length === 0 ? (
        <p>No published items yet.</p>
      ) : (
        items.map((item) => (
          <article key={item.id}>
            <p className="meta">
              {item.date} · {item.category} · {item.impact}
            </p>
            <h3>{item.title}</h3>
            <p>
              <strong>What:</strong> {item.what}
            </p>
            <p>
              <strong>Do:</strong> {item.action}
            </p>
            <p>
              Source: <a href={item.source}>{item.source}</a>
            </p>
          </article>
        ))
      )}

      <h2 id="sponsor">Sponsor this digest</h2>
      <p>
        One sponsor per edition, clearly marked SPONSORED, with no influence on
        ranking or inclusion. To sponsor, open an issue in{" "}
        <a href="https://github.com/datoga/agents-index">the public repo</a>.
      </p>
      <p>
        The first sponsor is agents.index itself. The code, the database schema
        and the queries that build this feed are public in the repo.
      </p>
    </main>
  );
}
