// A set's playlist links: matched by name, scheme-checked. Runs on Node's
// built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  listenLinkNodes,
  playlistUrl,
  serviceLine,
  setDetail,
  setListenLinks,
  setPlaylistName,
  swingStationLine,
} from "../../src/lib/playlists.ts";

test("setPlaylistName is the source_file without .csv", () => {
  assert.equal(
    setPlaylistName({ source_file: "2026-12-12 Social.csv", set_date: "2026-12-12", venue: "X" }),
    "2026-12-12 Social",
  );
  assert.equal(setPlaylistName({ source_file: "2026-03-01 St. Paul Swing" }), "2026-03-01 St. Paul Swing");
});

test("setPlaylistName falls back to date and venue", () => {
  assert.equal(
    setPlaylistName({ source_file: null, set_date: "2026-12-12T00:00:00Z", venue: " Social " }),
    "2026-12-12 Social",
  );
  assert.equal(setPlaylistName({ source_file: "", set_date: "", venue: "Social" }), null);
});

test("setDetail is what follows a spaced dash in the set's name", () => {
  const detail = (source_file, venue = "MADjam") => setDetail({ source_file, venue });
  assert.equal(detail("2027-01-15 MADjam - Novice Finals"), "Novice Finals");
  assert.equal(detail("2027-01-15-02 MADjam - Finals - Part 2.csv"), "Finals - Part 2");
  assert.equal(detail("2027-01-15 MADjam"), null);
  assert.equal(detail("2027-01-15 Tri-State Swing", "Tri-State Swing"), null);
  assert.equal(detail("2027-01-15 MADjam - Finals", "MADjam - Finals"), null);
  assert.equal(detail(null), null);
});

test("playlistUrl finds the playlist of that exact name", () => {
  const rows = [
    { name: "2026-12-12 Social Extended", url: "https://tidal.com/playlist/wrong" },
    { name: "2026-12-12 Social", url: "https://tidal.com/playlist/p1" },
  ];
  assert.equal(playlistUrl(rows, "2026-12-12 Social"), "https://tidal.com/playlist/p1");
  assert.equal(playlistUrl(rows, "2026-12-13 Social"), null);
});

test("playlistUrl refuses an unsafe URL and bad input", () => {
  assert.equal(playlistUrl([{ name: "A", url: "javascript:alert(1)" }], "A"), null);
  assert.equal(playlistUrl(null, "A"), null);
  assert.equal(playlistUrl([{ name: "A", url: "https://x.example" }], null), null);
  assert.equal(playlistUrl([null, { name: 1 }], "A"), null);
});

test("swingStationLine shows the counts there are, in words", () => {
  assert.equal(
    swingStationLine({ plays: 1234, likes: 1, followers: 7 }),
    "1,234 plays · 1 like · 7 followers",
  );
  assert.equal(swingStationLine({ plays: 3, likes: 0 }), "3 plays");
});

test("swingStationLine is null with nothing to show", () => {
  assert.equal(swingStationLine(null), null);
  assert.equal(swingStationLine({ plays: 0, likes: "5" }), null);
});

test("setListenLinks gives each service that has the set: TIDAL, SwingStation, Spotify", () => {
  const set = {
    source_file: "2026-12-12 Social.csv",
    spotify_playlist_url: "https://open.spotify.com/playlist/own",
    swingstation_url: "https://swingstation.app/sets/1",
  };
  const spotify = [{ name: "2026-12-12 Social", url: "https://open.spotify.com/playlist/byname" }];
  const tidal = [{ name: "2026-12-12 Social", url: "https://tidal.com/playlist/t1" }];
  assert.deepEqual(setListenLinks(set, spotify, tidal), [
    { label: "TIDAL", url: "https://tidal.com/playlist/t1", tracks: null },
    { label: "SwingStation", url: "https://swingstation.app/sets/1", tracks: null },
    { label: "Spotify", url: "https://open.spotify.com/playlist/own", tracks: null },
  ]);
});

test("setListenLinks falls back to the Spotify playlist of the set's name", () => {
  const set = { source_file: "2026-12-12 Social.csv", spotify_playlist_url: null };
  const spotify = [{ name: "2026-12-12 Social", url: "https://open.spotify.com/playlist/byname" }];
  assert.deepEqual(setListenLinks(set, spotify, []), [
    { label: "Spotify", url: "https://open.spotify.com/playlist/byname", tracks: null },
  ]);
});

test("setListenLinks is empty with no service, and drops unsafe URLs", () => {
  assert.deepEqual(setListenLinks({ source_file: "2026-12-12 Social" }, null, undefined), []);
  assert.deepEqual(
    setListenLinks(
      { source_file: "A", spotify_playlist_url: "javascript:alert(1)", swingstation_url: "ftp://x" },
      [],
      [],
    ),
    [],
  );
});

test("playlistUrl finds a service's Radio playlist for the Listen page", () => {
  const rows = [
    { name: "2026-12-12 Social", url: "https://tidal.com/playlist/p1" },
    { name: "Radio", url: "https://tidal.com/playlist/radio" },
  ];
  assert.equal(playlistUrl(rows, "Radio"), "https://tidal.com/playlist/radio");
});

test("setListenLinks carries each playlist's track count; SwingStation shares Spotify's", () => {
  const set = {
    source_file: "2026-11-26 The Open",
    spotify_playlist_url: "https://open.spotify.com/playlist/own",
    swingstation_url: "https://swingstation.app/p/1",
  };
  const spotify = [{ name: "2026-11-26 The Open", url: "https://open.spotify.com/playlist/byname", tracks_total: 5 }];
  const tidal = [{ name: "2026-11-26 The Open", url: "https://tidal.com/playlist/t1", tracks_total: 0 }];
  assert.deepEqual(setListenLinks(set, spotify, tidal), [
    { label: "TIDAL", url: "https://tidal.com/playlist/t1", tracks: 0 },
    { label: "SwingStation", url: "https://swingstation.app/p/1", tracks: 5 },
    { label: "Spotify", url: "https://open.spotify.com/playlist/own", tracks: 5 },
  ]);
});

test("setListenLinks gives no count for a non-count tracks_total", () => {
  const tidal = [{ name: "A", url: "https://tidal.com/playlist/t1", tracks_total: "12" }];
  assert.deepEqual(setListenLinks({ source_file: "A" }, [], tidal), [
    { label: "TIDAL", url: "https://tidal.com/playlist/t1", tracks: null },
  ]);
});

test("serviceLine counts the set playlists and the radio's tracks", () => {
  const rows = [
    { name: "2026-12-04 Swingle Bell Rock", tracks_total: 27 },
    { name: "2026-12-05 Swingle Bell Rock", tracks_total: 27 },
    { name: "Radio", tracks_total: 200 },
  ];
  assert.equal(serviceLine(rows), "2 playlists · radio 200 tracks");
  assert.equal(serviceLine([{ name: "A" }]), "1 playlist");
  assert.equal(serviceLine([{ name: "Radio", tracks_total: 1 }]), "0 playlists · radio 1 track");
});

test("serviceLine is null with no playlists", () => {
  assert.equal(serviceLine([]), null);
  assert.equal(serviceLine(null), null);
});

test("swingStationLine leads with the sets published", () => {
  assert.equal(swingStationLine({ sets: 10, plays: 10, likes: 2, followers: 0 }), "10 sets · 10 plays · 2 likes");
});

// The least of a Document listenLinkNodes uses: createElement for the count.
const fakeDoc = { createElement: () => ({ className: "", textContent: "" }) };

test("listenLinkNodes shows the service, its count, then the arrow", () => {
  const nodes = listenLinkNodes({ label: "TIDAL", url: "https://tidal.com/x", tracks: 29 }, fakeDoc);
  assert.equal(nodes.length, 3);
  assert.equal(nodes[0], "TIDAL");
  assert.equal(nodes[1].textContent, " 29");
  assert.equal(nodes[2], " ↗");
});

test("listenLinkNodes leaves the count out when unknown", () => {
  assert.deepEqual(listenLinkNodes({ label: "Spotify", url: "https://x", tracks: null }, fakeDoc), ["Spotify", " ↗"]);
});
