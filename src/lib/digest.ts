import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

// v1: content is data in the repo, versioned in git. No database.
// Gadato adds one JSON file per item under content/items/ and pushes;
// the Vercel build reads these files and generates every feed statically.

export type DigestCategory =
  | "capability"
  | "behavior"
  | "block"
  | "security"
  | "standard"
  | "release";
export type DigestImpact = "high" | "med" | "low";
export type DigestStatus = "draft" | "published";

export interface DigestItem {
  id: string;
  date: string; // YYYY-MM-DD
  category: DigestCategory;
  impact: DigestImpact;
  title: string;
  what: string;
  action: string;
  source: string;
  status: DigestStatus;
}

export interface Sponsor {
  id: string;
  name: string;
  url: string;
  text: string;
  active: boolean;
}

const CATEGORIES: DigestCategory[] = ["capability", "behavior", "block", "security", "standard", "release"];
const IMPACTS: DigestImpact[] = ["high", "med", "low"];

function isItem(value: unknown): value is DigestItem {
  if (!value || typeof value !== "object") return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.id === "string" &&
    typeof v.date === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(v.date) &&
    CATEGORIES.includes(v.category as DigestCategory) &&
    IMPACTS.includes(v.impact as DigestImpact) &&
    typeof v.title === "string" &&
    typeof v.what === "string" &&
    typeof v.action === "string" &&
    typeof v.source === "string" &&
    /^https?:\/\//.test(v.source) &&
    (v.status === "draft" || v.status === "published")
  );
}

export async function getPublishedItems(): Promise<DigestItem[]> {
  const dir = join(process.cwd(), "content", "items");
  let names: string[] = [];
  try {
    names = (await readdir(dir)).filter((n) => n.endsWith(".json")).sort();
  } catch {
    return [];
  }
  const items: DigestItem[] = [];
  for (const name of names) {
    try {
      const parsed: unknown = JSON.parse(await readFile(join(dir, name), "utf8"));
      if (isItem(parsed) && parsed.status === "published") items.push(parsed);
    } catch {
      // Skip unreadable/invalid files; the build must not fail on one bad item.
    }
  }
  return items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

export async function getActiveSponsor(): Promise<Sponsor | null> {
  try {
    const parsed: unknown = JSON.parse(
      await readFile(join(process.cwd(), "content", "sponsor.json"), "utf8"),
    );
    if (!parsed || typeof parsed !== "object") return null;
    const s = parsed as Record<string, unknown>;
    if (s.active !== true) return null;
    return {
      id: String(s.id ?? "sponsor"),
      name: String(s.name),
      url: String(s.url),
      text: String(s.text),
      active: true,
    };
  } catch {
    return null;
  }
}

export function formatItemPlain(item: DigestItem): string {
  return [
    `${item.date} | ${item.category.toUpperCase()} | ${item.impact.toUpperCase()}`,
    item.title,
    `What: ${item.what}`,
    `Do: ${item.action}`,
    `Source: ${item.source}`,
  ].join("\n");
}

export function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
