import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

// Content Collections, Astro 7.5.8. Typed schema, validated at build time.
// Gadato adds one JSON file per item under src/content/items/.

const items = defineCollection({
  loader: glob({ pattern: "**/*.json", base: "./src/content/items" }),
  schema: z.object({
    date: z.coerce.date(),
    category: z.enum(["capability", "behavior", "block", "security", "standard", "release"]),
    impact: z.enum(["high", "med", "low"]),
    title: z.string(),
    what: z.string(),
    action: z.string(),
    source: z.string().url(),
    status: z.enum(["draft", "published"]).default("draft"),
  }),
});

const sponsor = defineCollection({
  loader: glob({ pattern: "**/*.json", base: "./src/content/sponsor" }),
  schema: z.object({
    name: z.string(),
    url: z.string().url(),
    text: z.string(),
    active: z.boolean(),
  }),
});

export const collections = { items, sponsor };
