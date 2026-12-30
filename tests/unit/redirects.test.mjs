// The rules in public/_redirects that keep old slash-ended addresses working.
// A rule that pointed anywhere but its own page could bring back a loop.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rules = readFileSync(new URL("../../public/_redirects", import.meta.url), "utf8")
  .split("\n")
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => line.split(/\s+/));

test("each slash-ended address serves its own page instead of redirecting", () => {
  const slashed = rules.filter(([from]) => from.endsWith("/"));
  assert.ok(slashed.length > 0);
  for (const [from, to, status] of slashed) {
    assert.equal(to, from.slice(0, -1));
    assert.equal(status, "200");
  }
});

test("no rule rewrites an address without a slash", () => {
  for (const [from, , status] of rules) {
    if (!from.endsWith("/")) assert.notEqual(status, "200", from);
  }
});
