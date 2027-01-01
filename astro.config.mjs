import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Astro 7.5.8 (latest, verified 2027-01-01 via npm view astro version).
// Node 26 (see .nvmrc / .node-version, and Vercel nodeVersion).
export default defineConfig({
  site: "https://agents-index.vercel.app",
  integrations: [sitemap()],
});
