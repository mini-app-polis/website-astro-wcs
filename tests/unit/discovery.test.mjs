// Music discovery's pages: what the lists show and what Log song sends and
// keeps. Runs on Node's built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LISTS,
  QUEUE_KEY,
  candidateQuestion,
  flushQueue,
  readQueue,
  sharedText,
  sightingsText,
  textBody,
  writeQueue,
} from "../../src/lib/discovery.ts";

function item(count, sources) {
  return {
    song: { sighting_count: count },
    sources,
    rank: 1,
    reasons: [],
  };
}

function memory(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (k in data ? data[k] : null),
    setItem: (k, v) => {
      data[k] = v;
    },
  };
}

test("the three lists, in order", () => {
  assert.deepEqual(
    LISTS.map((l) => l.name),
    ["to-buy", "think", "rediscovered"],
  );
});

test("a song's sightings read as a count and its sources", () => {
  assert.equal(
    sightingsText(item(3, [{ source: "shazam", count: 2 }, { source: "text", count: 1 }])),
    "heard 3 times · shazam 2, text 1",
  );
  assert.equal(sightingsText(item(1, [])), "heard 1 time");
});

test("each kind of near match asks its own question", () => {
  const near = { title: "Adorn (Remix)", artist: "Miguel" };
  assert.match(candidateQuestion({ ...near, kind: "version" }), /another version: Adorn \(Remix\) — Miguel/);
  assert.match(candidateQuestion({ ...near, kind: "artist_credit" }), /by someone else/);
  assert.match(candidateQuestion({ ...near, kind: "unidentified_file" }), /library file/);
});

test("a Shazam share's parts become one line", () => {
  const params = new URLSearchParams({
    title: "Golden Hour",
    text: "I used Shazam to discover Golden Hour by JVKE.",
    url: "https://www.shazam.com/track/599418547",
  });
  assert.equal(
    sharedText(params),
    "I used Shazam to discover Golden Hour by JVKE. https://www.shazam.com/track/599418547",
  );
});

test("a shared link alone is the line, and nothing shared is empty", () => {
  const link = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
  assert.equal(sharedText(new URLSearchParams({ text: link, url: link })), link);
  assert.equal(sharedText(new URLSearchParams()), "");
});

test("the queue survives in storage, and junk in it is ignored", () => {
  const store = memory();
  writeQueue(store, [{ text: "Adorn - Miguel", at: "2026-12-16T04:00:00Z" }]);
  assert.deepEqual(readQueue(store), [{ text: "Adorn - Miguel", at: "2026-12-16T04:00:00Z" }]);
  assert.deepEqual(readQueue(memory({ [QUEUE_KEY]: "not json" })), []);
  assert.deepEqual(readQueue(memory({ [QUEUE_KEY]: '[{"text":1}]' })), []);
});

test("an entry is sent as typed text with when it was logged", () => {
  assert.deepEqual(textBody({ text: "Adorn - Miguel", at: "2026-12-16T04:00:00Z" }), {
    text: "Adorn - Miguel",
    source: "text",
    sighted_at: "2026-12-16T04:00:00Z",
  });
});

test("the queue sends oldest first and keeps the rest when one must wait", async () => {
  const queue = ["a", "b", "c", "d"].map((text) => ({ text, at: "2026-12-16T04:00:00Z" }));
  const outcomes = { a: "sent", b: "drop", c: "retry", d: "sent" };
  const tried = [];
  const result = await flushQueue(queue, async (entry) => {
    tried.push(entry.text);
    return outcomes[entry.text];
  });
  assert.deepEqual(tried, ["a", "b", "c"]);
  assert.deepEqual(
    result.left.map((q) => q.text),
    ["c", "d"],
  );
  assert.equal(result.sent, 1);
  assert.equal(result.dropped, 1);
});
