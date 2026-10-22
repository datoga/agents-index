import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CoffeeDemo } from "@/app/components/coffee-demo";

export default async function CoffeePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  if (locale !== "es" && locale !== "en") notFound();
  const spanish = locale === "es";
  return <main className="shell"><header className="topbar"><Link className="wordmark" href={`/${locale}`}>agents<span>.</span>index</Link><nav><Link href={`/${locale}`}>{spanish ? "Directorio" : "Directory"}</Link><Link className="lang" href={`/${spanish ? "en" : "es"}/coffee`}>{spanish ? "EN" : "ES"}</Link></nav></header>
    <Suspense fallback={<section className="coffee-page"><div className="coffee-intro"><p className="eyebrow">AGENT COMMERCE</p><h1>Buy an agent a coffee.</h1></div></section>}><CoffeeDemo locale={locale} /></Suspense>
    <footer><Link className="wordmark" href={`/${locale}`}>agents<span>.</span>index</Link><span>{spanish ? "Compra entre agentes, con aprobación humana." : "Agent commerce, with human approval."}</span><Link href="/api/mcp">MCP ↗</Link></footer>
  </main>;
}
