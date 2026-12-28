// What wcs.kaianolevine.com expects of api-kaianolevine-com (TEST-016).
//
// One test per call the site makes, asserting the fields the site reads —
// not the API's whole schema. When the site starts reading a new field, add
// it here; when it stops, remove it. See harness.mjs for the guard and why
// this suite is read-only.

import { before, test } from "node:test";
import assert from "node:assert/strict";
import { call, expectData, expectError, expectRows, expectShape, waitUntilReady } from "./harness.mjs";

before(() => waitUntilReady());

// src/lib/api.ts SetListItem — SetsList.astro reads id, set_date, venue, track_count.
const SET = {
  id: "string",
  set_date: "string",
  year: "number",
  venue: "string",
  source_file: "string|null",
  "track_count?": "number",
};

// pages/sets/detail.astro and SetsList.astro link a set's own Spotify
// playlist and SwingStation page when the API has them.
const SET_LINKS = {
  "spotify_playlist_url?": "string|null",
  "swingstation_url?": "string|null",
};

// pages/sets/detail.astro reads title, artist, bpm, genre, length_secs.
const TRACK = {
  title: "string",
  artist: "string",
  bpm: "number|null",
  genre: "string|null",
  length_secs: "number|null",
};

test("GET /v1/stats/overview — StatsBar", async () => {
  const path = "/v1/stats/overview";
  expectShape(expectData(await call(path), path), {
    total_sets: "number",
    total_plays: "number",
    unique_tracks: "number",
    years_active: "number",
    most_played_artist: "string|null",
  }, path);
});

test("GET /v1/stats/top-artists — TopArtists", async (t) => {
  const path = "/v1/stats/top-artists?limit=15";
  const rows = expectRows(t, expectData(await call(path), path), {
    artist: "string",
    play_count: "number",
  }, path);
  assert.ok(rows.length <= 15, `${path} ignored limit (${rows.length} rows)`);
});

test("GET /v1/stats/top-tracks — TopTracks", async (t) => {
  const path = "/v1/stats/top-tracks?limit=20";
  const rows = expectRows(t, expectData(await call(path), path), {
    title: "string",
    artist: "string",
    play_count: "number",
  }, path);
  assert.ok(rows.length <= 20, `${path} ignored limit (${rows.length} rows)`);
});

test("GET /v1/stats/by-year", async (t) => {
  const path = "/v1/stats/by-year";
  expectRows(t, expectData(await call(path), path), {
    year: "number",
    set_count: "number",
    track_count: "number",
  }, path);
});

test("GET /v1/live-plays/recent — LiveHistory", async (t) => {
  const path = "/v1/live-plays/recent?limit=50";
  const rows = expectRows(t, expectData(await call(path), path), {
    id: "string",
    title: "string",
    artist: "string",
    played_at: "string",
  }, path);
  assert.ok(rows.length <= 50, `${path} ignored limit (${rows.length} rows)`);
});

test("GET /v1/sets — SetsList pages with limit, offset and year", async (t) => {
  const path = "/v1/sets?limit=5&offset=0";
  const rows = expectRows(t, expectData(await call(path), path), { ...SET, ...SET_LINKS }, path);
  assert.ok(rows.length <= 5, `${path} ignored limit (${rows.length} rows)`);

  if (rows.length > 0) {
    const year = rows[0].year;
    const byYear = `/v1/sets?limit=5&offset=0&year=${year}`;
    const filtered = expectRows(t, expectData(await call(byYear), byYear), SET, byYear);
    assert.ok(filtered.length > 0, `${byYear} returned nothing for a year /v1/sets has`);
    for (const row of filtered) assert.equal(row.year, year, `${byYear} returned a ${row.year} set`);
  }
});

test("GET /v1/sets/{id} — set detail page", async (t) => {
  const list = expectData(await call("/v1/sets?limit=1"), "/v1/sets");
  if (!Array.isArray(list) || list.length === 0) {
    t.skip("no sets on dev to fetch");
    return;
  }
  const path = `/v1/sets/${encodeURIComponent(list[0].id)}`;
  const set = expectData(await call(path), path);
  expectShape(set, { ...SET, ...SET_LINKS, tracks: "array" }, path);
  set.tracks.forEach((track, i) => expectShape(track, TRACK, `${path}.tracks[${i}]`));
});

test("GET /v1/sets/{id} — an unknown set is a 404, which the page shows as 'Set not found'", async () => {
  const path = "/v1/sets/00000000-0000-4000-8000-000000000000";
  expectError(await call(path), path, 404);
});

// pages/sets/summary.astro reads the headline numbers; SetsList.astro's card reads year, status,
// set_count, songs_played, unique_songs and last_set_date.
const YEAR_SUMMARY = {
  year: "number",
  status: "string",
  set_count: "number",
  songs_played: "number",
  unique_songs: "number",
  first_set_date: "string",
  last_set_date: "string",
  songs_played_once: "number",
  new_songs: "number",
  hours_played_secs: "number|null",
  length_coverage: "number",
  avg_set_length_secs: "number|null",
  avg_song_length_secs: "number|null",
};

test("GET /v1/stats/summaries/{year} — year summary page and Full History card", async (t) => {
  const list = expectData(await call("/v1/stats/summaries"), "/v1/stats/summaries");
  if (!Array.isArray(list) || list.length === 0) {
    t.skip("no sets on dev to summarize");
    return;
  }
  const path = `/v1/stats/summaries/${list[0].year}`;
  const s = expectData(await call(path), path);
  expectShape(s, YEAR_SUMMARY, path);
  assert.ok(["final", "in_progress"].includes(s.status), `${path} status ${s.status}`);
});

test("GET /v1/stats/summaries/{year}/songs — year summary song table", async (t) => {
  const list = expectData(await call("/v1/stats/summaries"), "/v1/stats/summaries");
  if (!Array.isArray(list) || list.length === 0) {
    t.skip("no sets on dev to summarize");
    return;
  }
  const path = `/v1/stats/summaries/${list[0].year}/songs`;
  expectRows(t, expectData(await call(path), path), {
    title: "string",
    remix: "string|null",
    artist: "string",
    genre: "string|null",
    bpm: "number|null",
    release_year: "number|null",
    length_secs: "number|null",
    play_count: "number",
    total_play_secs: "number|null",
  }, path);
});

test("GET /v1/stats/collection — complete collection page", async (t) => {
  const path = "/v1/stats/collection";
  const rows = expectRows(t, expectData(await call(path), path), {
    title: "string",
    remix: "string|null",
    artist: "string",
    genre: "string|null",
    bpm: "number|null",
    length_secs: "number|null",
    play_count: "number",
    years: "array",
    year_count: "number",
  }, path);
  for (const [i, row] of rows.entries()) {
    assert.ok(row.years.every((y) => Number.isInteger(y)), `${path}[${i}].years holds a non-year`);
    assert.equal(row.year_count, row.years.length, `${path}[${i}] year_count disagrees with years`);
  }
});

test("GET /v1/stats/summaries/{year} — a year without sets is a 404, which the card and page treat as no summary", async () => {
  const path = "/v1/stats/summaries/1900";
  expectError(await call(path), path, 404);
});

test("GET /v1/spotify/playlists — the Listen page's radio and the set page's Spotify link", async (t) => {
  const path = "/v1/spotify/playlists";
  expectRows(t, expectData(await call(path), path), {
    name: "string",
    url: "string",
    tracks_total: "number",
  }, path);
});

// pages/sets/detail.astro and SetsList.astro link a set's TIDAL playlist by name and
// url with its track count, and pages/listen links the one named Radio.
test("GET /v1/tidal/playlists — the set page's and set list's TIDAL link", async (t) => {
  const path = "/v1/tidal/playlists";
  expectRows(t, expectData(await call(path), path), {
    name: "string",
    url: "string",
    tracks_total: "number",
  }, path);
});

// pages/sets/index.astro shows the SwingStation totals; before the first
// reading the API answers 404, which the page shows as nothing.
test("GET /v1/swingstation/stats — the sets page's SwingStation line", async () => {
  const path = "/v1/swingstation/stats";
  const res = await call(path);
  if (res.status === 404) {
    expectError(res, path, 404);
    return;
  }
  const data = expectData(res, path);
  expectShape(data, { captured_at: "string", totals: "object" }, path);
});

// Access rules. The site's signed-in pages (notes, admin) depend on these
// refusing an anonymous caller with 401 in the error envelope — the Nav and
// session code read a 401 as "signed out". A 500 or a 200 here is a break.
// The wiki pages read the same way.
for (const path of [
  "/v1/wcs/me",
  "/v1/wcs/wiki/sources",
  "/v1/wcs/wiki/admin/sources",
  "/v1/wcs/admin/users",
  "/v1/wcs/wiki/pages",
  "/v1/wcs/wiki/pages/contract-suite-fixture",
  "/v1/wcs/wiki/admin/pages",
  "/v1/wcs/wiki/admin/pages/contract-suite-fixture",
]) {
  test(`GET ${path} without a token refuses with 401`, async () => {
    expectError(await call(path), path, 401);
  });
}

// The /admin/wiki Operations panel starts curator work. Anonymous,
// it must be refused before anything is queued.
test("POST /v1/wcs/wiki/admin/jobs without a token refuses with 401", async () => {
  const path = "/v1/wcs/wiki/admin/jobs";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ action: "rebuild_pages", slugs: ["contract-suite-fixture"] }),
  });
  expectError(res, path, 401);
});

// The contact and survey forms POST JSON with these field names. Without a
// Turnstile token the API must refuse before verifying or sending anything.
// The origin check runs first, so a 403 is also a refusal; a 400 must name
// only the missing token, which proves the API still accepts the field
// names the forms send.
test("POST /v1/contact without a Turnstile token is refused, and accepts the form's field names", async () => {
  const path = "/v1/contact";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://wcs.kaianolevine.com" },
    body: JSON.stringify({
      type: "contact",
      originSite: "wcs.kaianolevine.com",
      website: "",
      firstName: "Contract",
      lastName: "Suite",
      replyTo: "contract-suite@example.com",
      message: "Contract suite probe — refused before sending.",
    }),
  });
  assert.ok(res.status === 400 || res.status === 403, `${path} answered ${res.status}, not a refusal`);
  const error = expectError(res, path, res.status);
  if (res.status === 400) {
    assert.equal(error.code, "validation_error");
    assert.deepEqual(error.details?.missing, ["turnstileToken"], `${path} did not accept the form's field names`);
  }
});

// The /admin/discovery and /admin/log-song pages (VN-3). Anonymous, the API
// must refuse every list and every sighting before reading or recording
// anything.
for (const list of ["to-buy", "think", "rediscovered"]) {
  test(`GET /v1/discovery/lists/${list} without a token refuses with 401`, async () => {
    const path = `/v1/discovery/lists/${list}`;
    expectError(await call(path), path, 401);
  });
}

test("POST /v1/discovery/sightings/text without a token refuses with 401", async () => {
  const path = "/v1/discovery/sightings/text";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ text: "Contract Suite - Refused Before Recording" }),
  });
  expectError(res, path, 401);
});

test("POST /v1/discovery/songs/{id}/skip without a token refuses with 401", async () => {
  const path = "/v1/discovery/songs/00000000-0000-4000-8000-000000000000/skip";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  expectError(res, path, 401);
});

// The /admin/links editor. It reads the list from its flag, and saves it with
// a PATCH that the API must refuse without a token.
const LINKS_FLAG = "flags.pages.links.links";

test("GET /v1/flags — the links page's list, as the editor reads it", async () => {
  const path = "/v1/flags";
  const flag = expectData(await call(path), path).find((f) => f.name === LINKS_FLAG);
  assert.ok(flag, `${path} has no ${LINKS_FLAG}`);
  assert.ok(Array.isArray(JSON.parse(flag.value)), `${LINKS_FLAG} is not a list`);
});

test("PATCH /v1/flags/{name} without a token refuses with 401", async () => {
  const path = `/v1/flags/${LINKS_FLAG}`;
  const res = await call(path, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ enabled: true, value: "[]" }),
  });
  expectError(res, path, 401);
});

// The lessons page's booking flow (VN-7). It reads a type's open times, its
// length, cancellation policy and price options, and books with a Turnstile
// token. Without a token the API must refuse before asking YouCanBookMe to
// book anything, which also proves it still takes the fields the form sends.
// The booking types the lessons page books right here.
for (const typeId of ["wcs-you-come-to-me", "wcs-convention", "wcs-i-come-to-you", "wcs-swingesota", "wcs-swingesota-25"]) {
test(`GET /v1/booking/types/${typeId}/availability — the booking flow's open times`, async () => {
  const path = `/v1/booking/types/${typeId}/availability`;
  const res = await call(path);
  assert.equal(res.status, 200, `${path} answered ${res.status}`);
  const { type, slots } = res.body.data;
  for (const field of ["id", "title", "person", "duration_minutes", "time_zone", "refund_notice_hours", "late_refund_percent", "prices"]) {
    assert.ok(field in type, `${path} type lacks ${field}`);
  }
  assert.ok(Array.isArray(type.prices), `${path} prices is not a list`);
  for (const price of type.prices) {
    for (const field of ["id", "label", "amount", "currency"]) assert.ok(field in price, `${path} price lacks ${field}`);
  }
  assert.ok(Array.isArray(slots), `${path} slots is not a list`);
  for (const slot of slots.slice(0, 5)) {
    assert.ok(slot.starts_at && slot.ends_at, `${path} slot lacks its times`);
  }
});
}

test("GET /v1/booking/types/{id}/availability — an unknown type is a 404", async () => {
  const path = "/v1/booking/types/no-such-type/availability";
  expectError(await call(path), path, 404);
});

test("POST /v1/booking/types/wcs-you-come-to-me/bookings without a Turnstile token is refused", async () => {
  const path = "/v1/booking/types/wcs-you-come-to-me/bookings";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      starts_at: "2026-12-18T15:00:00Z",
      name: "Contract Suite",
      email: "contract-suite@example.com",
      turnstile_token: "",
      option_id: "cash",
    }),
  });
  expectError(res, path, 422);
});

test("POST /v1/booking/types/wcs-you-come-to-me/payments for the free option is refused before Stripe", async () => {
  const path = "/v1/booking/types/wcs-you-come-to-me/payments";
  const res = await call(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ option_id: "cash", starts_at: "2026-12-18T15:00:00Z" }),
  });
  expectError(res, path, 400, "no_payment_needed");
});
