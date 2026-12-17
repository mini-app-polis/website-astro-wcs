// A set's playlist links: matched by name, scheme-checked. Runs on Node's
// built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import { playlistUrl, setListenLinks, setPlaylistName, swingStationLine } from "../../src/lib/playlists.ts";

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

test("setListenLinks gives each service that has the set, Spotify first", () => {
  const set = {
    source_file: "2026-12-12 Social.csv",
    spotify_playlist_url: "https://open.spotify.com/playlist/own",
    swingstation_url: "https://swingstation.app/sets/1",
  };
  const spotify = [{ name: "2026-12-12 Social", url: "https://open.spotify.com/playlist/byname" }];
  const tidal = [{ name: "2026-12-12 Social", url: "https://tidal.com/playlist/t1" }];
  assert.deepEqual(setListenLinks(set, spotify, tidal), [
    { label: "Spotify", url: "https://open.spotify.com/playlist/own" },
    { label: "TIDAL", url: "https://tidal.com/playlist/t1" },
    { label: "SwingStation", url: "https://swingstation.app/sets/1" },
  ]);
});

test("setListenLinks falls back to the Spotify playlist of the set's name", () => {
  const set = { source_file: "2026-12-12 Social.csv", spotify_playlist_url: null };
  const spotify = [{ name: "2026-12-12 Social", url: "https://open.spotify.com/playlist/byname" }];
  assert.deepEqual(setListenLinks(set, spotify, []), [
    { label: "Spotify", url: "https://open.spotify.com/playlist/byname" },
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
