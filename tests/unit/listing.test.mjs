// What search engines and share previews are given: the listed pages, and the
// files the head and robots.txt name. Runs on Node's built-in type stripping.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { inSitemap, isUnlisted } from "../../src/lib/listing.ts";

const root = new URL("../../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");

test("the owner's, signed-in and passing pages are not listed", () => {
  for (const path of ["/admin/users", "/admin/catalog/rules", "/notes", "/notes/ask", "/sign-in", "/thanks", "/404"]) {
    assert.equal(isUnlisted(path), true, path);
    assert.equal(inSitemap(path), false, path);
  }
});

test("public pages are listed; one empty without its query is only left out of the sitemap", () => {
  for (const path of ["/", "/sets", "/booking/lessons", "/wiki", "/notesy"]) assert.equal(inSitemap(path), true, path);
  assert.equal(isUnlisted("/sets/detail"), false);
  assert.equal(inSitemap("/sets/detail"), false);
});

test("every icon and share image named is in public/", () => {
  const pages = readdirSync(new URL("src/pages", root), { recursive: true }).filter((f) => f.endsWith(".astro"));
  const source = [read("src/layouts/Base.astro"), ...pages.map((f) => read(`src/pages/${f}`))].join("\n");
  const files = [
    ...source.matchAll(/<link rel="(?:icon|apple-touch-icon)"[^>]*href="([^"]+)"/g),
    ...source.matchAll(/ogImage ?= ?"([^"]+)"/g),
  ].map((m) => m[1]);
  assert.ok(files.length >= 5, String(files));
  for (const file of files) assert.ok(existsSync(new URL(`public${file}`, root)), file);
});

test("robots.txt names the sitemap the build writes", () => {
  assert.match(read("public/robots.txt"), /^Sitemap: https:\/\/wcs\.kaianolevine\.com\/sitemap-index\.xml$/m);
});
