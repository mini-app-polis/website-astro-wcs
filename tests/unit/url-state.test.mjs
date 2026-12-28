// The selections a page keeps in its URL. Runs on Node's built-in type
// stripping (Node >= 22.18).

import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { parseSort, readParam, sortParam, withParams, writeParams } from "../../src/lib/url-state.ts";

afterEach(() => {
  delete globalThis.location;
  delete globalThis.history;
});

function at(url) {
  const { pathname, search, hash } = new URL(url, "https://example.test");
  const written = [];
  globalThis.location = { pathname, search, hash };
  globalThis.history = { state: { kept: 1 }, replaceState: (state, _, to) => written.push([state, to]) };
  return written;
}

test("withParams sets, replaces and takes out, keeping the rest", () => {
  assert.equal(withParams("", { year: "2026" }), "?year=2026");
  assert.equal(withParams("?as=public&q=a", { q: "b & c", kind: "" }), "?as=public&q=b+%26+c");
  assert.equal(withParams("?q=a", { q: null }), "");
});

test("readParam reads a selection, and only an allowed one", () => {
  at("/sets?year=2019&view=grid");
  assert.equal(readParam("year"), "2019");
  assert.equal(readParam("view", ["month", "list"]), "");
  assert.equal(readParam("none"), "");
});

test("readParam reads nothing at build, where there is no URL", () => {
  assert.equal(readParam("q"), "");
});

test("writeParams replaces the URL in place, keeping its hash and state", () => {
  const written = at("/sets?year=2019#list");
  writeParams({ year: "2020" });
  assert.deepEqual(written, [[{ kept: 1 }, "/sets?year=2020#list"]]);
});

test("writeParams leaves a URL that already says it alone, and survives a refusal", () => {
  const written = at("/sets?year=2019");
  writeParams({ year: "2019", q: "" });
  assert.deepEqual(written, []);
  globalThis.history.replaceState = () => {
    throw new Error("too many");
  };
  assert.doesNotThrow(() => writeParams({ year: "2020" }));
});

test("a sort survives the trip through the URL, and an unknown column is none", () => {
  const keys = ["title", "play_count"];
  assert.deepEqual(parseSort(sortParam("play_count", true), keys), { key: "play_count", descending: true });
  assert.deepEqual(parseSort(sortParam("title", false), keys), { key: "title", descending: false });
  assert.equal(parseSort("-secret", keys), null);
  assert.equal(parseSort("", keys), null);
});
