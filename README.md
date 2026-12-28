# website-astro-wcs

West Coast Swing site for `wcs.kaianolevine.com` — built with Astro + Tailwind, deployed to Cloudflare Pages.

## Stack

| Layer | Choice |
|---|---|
| Framework | Astro 7 (static output) + Preact islands |
| Adapter | None — every page is static; authorization is enforced by the API |
| Styles | Tailwind CSS 4 via `@tailwindcss/vite` |
| Auth | `@clerk/astro`, client-side only (sign-in, session token for API calls) |
| Hosting | Cloudflare Pages |
| Primary API | `api-kaianolevine-com` on Railway — sets, live plays, stats, contact form |

## Running locally

```bash
cp .env.example .env   # fill in your values
npm install
npm run dev            # http://localhost:4321
npm run build          # verify build succeeds
```

## Environment variables

Every variable the site reads is listed, with what it does and whether it
is required, in [`.env.example`](.env.example). All are read at build time and baked into the static output, and `astro build` stops when a required one is unset. `PUBLIC_API_URL` is injected into `<html data-api-url>`; client-side fetches read it from there. Access to notes and admin pages is decided by the API's scope checks, not by anything in this site.

## Pages

| Route | Notes |
|---|---|
| `/` | Hero + StatsBar + feature cards |
| `/dj-marvel` | DJ links hub |
| `/sets` | Year filter + paginated set list; text after a spaced dash in a set's `source_file` (`2027-01-15 MADjam - Novice Finals`) shows beside its venue |
| `/sets/detail?id=<id>` | Set detail + track table, titled with the venue and that same detail |
| `/sets/collection` | Complete collection — every song, by years played |
| `/sets/summary` | Annual summary |
| `/live` | Last 50 live plays |
| `/catalog` | Top artists + top tracks |
| `/notes` | Signed-in lesson notes (Clerk sign-in; API decides access) |
| `/notes/detail?id=<id>` | Individual note detail |
| `/notes/ask` | Ask questions of the notes |
| `/notes/admin`, `/notes/admin/detail` | Admin view of notes |
| `/wiki`, `/wiki/page?slug=<slug>` | The WCS wiki: page documents from wiki-curator-cog, filtered by the API to the sources the reader can see |
| `/admin/wiki`, `/admin/wiki/page?slug=<slug>` | Every wiki page, private citations marked; `?as=public` shows what a reader with no grants sees |
| `/admin/users`, `/admin/notes`, `/admin/notes/detail` | Admin pages (`/admin` redirects to `/admin/users`) |
| `/admin/links` | Editor for the list on links.kaianolevine.com, kept in the API flag `flags.pages.links.links`; a save shows there at once |
| `/sign-in` | Clerk sign-in |
| `/booking` | Booking index + `/booking/lessons` + `/booking/press-kit` |
| `/locate` | Where Kaiano is dancing and DJing: a Month and a List view of his public Google Calendar, read by the browser |
| `/contact` | Contact form → api-kaianolevine-com |
| `/survey` | Survey form → api-kaianolevine-com |
| `/listen` | The DJ's music on Spotify, TIDAL and SwingStation: profile, radio playlists, SwingStation numbers |
| `/about` | Coming soon |

Redirects: `/book-now` → `/booking/lessons` and `/spotify` → `/listen` (astro.config), `/submit-music` → deejaytools.com (`public/_redirects`).

## Links to a selection

What a page has selected (a filter, a view, an open item) is kept in its URL, so the address bar can be shared. Read and write it with `src/lib/url-state.ts`, and check a value against the page's options before using it: a link says whatever its author wrote. A default such as this year is left out. Student names and the notes search stay out of the URL.

## Deploy

CI is the canonical pipeline from `mini-app-polis/.github` (`.github/workflows/ci.yml`): it builds the site and uploads `dist` to Cloudflare Pages, the dev site from `dev` and production, after a release, from `main`; Pages' own Git builds are off. The build values come from repository variables synced from Doppler by `infra`, and the `smoke` job checks the deployed site.
