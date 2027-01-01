import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Astro 7.5.8 (latest, verified 2027-01-01 via npm view astro version).
// Node 26 (see .nvmrc / .node-version, and Vercel nodeVersion).
export default defineConfig({
  // Temporary deployment URL. `agents.index` is the brand, not a
  // registrable domain (.index TLD does not exist in the root zone).
  // Change `site` here when David chooses the real domain.
  site: "https://agents-index.vercel.app",
  integrations: [sitemap()],
});
