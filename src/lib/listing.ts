// Which pages search engines are shown. Their addresses alone decide it, for
// the page itself (layouts/Base.astro) and the sitemap (astro.config.mjs).

/** Pages for the owner, for people signed in, or only reached from another. */
const UNLISTED = ["/admin", "/notes", "/sign-in", "/thanks", "/404"];

/** Pages that are empty without a query, or not written yet. */
const NOT_IN_SITEMAP = ["/sets/detail", "/wiki/page", "/about"];

const under = (paths: string[], path: string) => paths.some((p) => path === p || path.startsWith(`${p}/`));

/** Whether a page asks search engines not to list it. */
export function isUnlisted(path: string): boolean {
  return under(UNLISTED, path);
}

/** Whether the sitemap names a page. */
export function inSitemap(path: string): boolean {
  return !isUnlisted(path) && !under(NOT_IN_SITEMAP, path);
}
