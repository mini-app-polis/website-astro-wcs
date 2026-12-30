import { defineConfig } from "astro/config";
import tailwindcss from "@tailwindcss/vite";
import sitemap from "@astrojs/sitemap";
import clerk from "@clerk/astro";
import preact from "@astrojs/preact";
import requireEnv from "./integrations/require-env.mjs";
import { inSitemap } from "./src/lib/listing.ts";

// Static. No adapter, no server runtime, no bindings — the same shape as the
// fleet's other sites.
//
// This site used to be output: "server" with @astrojs/cloudflare, because auth
// was enforced in page frontmatter. That is what chained hosting to the Astro
// version: the adapter's peer dependency decided which Astro major was
// installable, and v11 — the last release supporting Cloudflare Pages — pinned
// this site to Astro 4 and its advisories.
//
// Authorization now happens in one place, api.kaianolevine.com, which was
// already the only real gate: every /v1/wcs/* route is scope-guarded and the
// pages here only ever hid a shell. Nothing in src/ needs a request now, so
// nothing needs an adapter, and the Astro version is free to move.
//
// Clerk stays exactly as it was. It never required an adapter — output:
// "server" did. <SignIn>, <UserButton> and <Show> mount client-side either way.
export default defineConfig({
  site: "https://wcs.kaianolevine.com",
  output: "static",
  // Addresses have no slash at the end: each page is one file (sets.html),
  // which Cloudflare Pages serves at /sets. For /sets/, see public/_redirects.
  trailingSlash: "never",
  build: { format: "file" },
  redirects: {
    "/book-now": "/booking/lessons",
    "/spotify": "/listen",
  },
  integrations: [requireEnv(["PUBLIC_API_URL", "PUBLIC_TURNSTILE_SITE_KEY", "GOOGLE_CALENDAR_PUBLIC_API_KEY"]), clerk(), preact(), sitemap({ filter: (page) => inSitemap(new URL(page).pathname) })],
  vite: {
    plugins: [tailwindcss()],
  },
});
