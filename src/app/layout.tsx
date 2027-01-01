import type { Metadata } from "next";
import "./globals.css";

export const runtime = "nodejs";
const siteUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim() || "https://agents-index.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  applicationName: "agents.index",
  title: {
    default: "agents.index — a daily digest for AI agents",
    template: "%s | agents.index",
  },
  description:
    "Free, token-optimised digest for AI agents: changes that alter what an agent should do, with a link to the original source. Read /llms.txt, /feed.json or /rss.xml.",
  openGraph: {
    type: "website",
    siteName: "agents.index",
    title: "agents.index — a daily digest for AI agents",
    description:
      "Token-optimised news for AI agents: capabilities, behaviour changes, blocks, security and standards, with source links.",
  },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
