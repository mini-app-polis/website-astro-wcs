// The /admin/links editor's list: what it reads, checks, moves and saves.
// Runs on Node's built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  canSave,
  cleanUrl,
  headingProblem,
  linkProblem,
  moveLink,
  moveSection,
  readSections,
  writeSections,
} from "../../src/lib/links.ts";

const a = { label: "A", url: "https://a.example" };
const b = { label: "B", url: "https://b.example" };
const c = { label: "C", url: "https://c.example" };

test("readSections groups links as the page does, those without a heading first", () => {
  const value = JSON.stringify([{ ...a, group: "One" }, { ...b, group: "Two" }, c, { ...c, group: "One" }]);
  assert.deepEqual(readSections(value), [
    { heading: "", links: [c] },
    { heading: "One", links: [a, c] },
    { heading: "Two", links: [b] },
  ]);
});

test("readSections reads an empty list, and refuses a value that is not a list", () => {
  for (const empty of ["[]", "", null]) assert.deepEqual(readSections(empty), []);
  for (const bad of ["{", "{}", '"x"', "null"]) assert.equal(readSections(bad), null, bad);
});

test("readSections keeps a malformed link to be fixed", () => {
  assert.deepEqual(readSections('[{"label":"A"},null]'), [
    { heading: "", links: [{ label: "A", url: "" }, { label: "", url: "" }] },
  ]);
});

test("writeSections trims, completes addresses, and leaves out empty sections", () => {
  const value = writeSections([
    { heading: "", links: [{ label: " A ", url: " a.example " }] },
    { heading: "Empty", links: [] },
    { heading: " One ", links: [b] },
  ]);
  assert.deepEqual(JSON.parse(value), [
    { label: "A", url: "https://a.example" },
    { ...b, group: "One" },
  ]);
  assert.equal(writeSections(readSections(value)), value);
});

test("cleanUrl adds https:// only when there is no scheme", () => {
  assert.equal(cleanUrl("a.example/x"), "https://a.example/x");
  assert.equal(cleanUrl("http://a.example"), "http://a.example");
  assert.equal(cleanUrl("mailto:a@a.example"), "mailto:a@a.example");
  assert.equal(cleanUrl("  "), "");
});

test("linkProblem names what the API would leave off the page", () => {
  assert.equal(linkProblem(a), null);
  assert.equal(linkProblem({ label: "x".repeat(80), url: "a.example" }), null);
  for (const bad of [
    { ...a, label: " " },
    { ...a, label: "x".repeat(81) },
    { ...a, url: "" },
    { ...a, url: "http://a.example" },
    { ...a, url: "javascript:alert(1)" },
    { ...a, url: "https://a.example/x y" },
    { ...a, url: `https://a.example/${"x".repeat(2000)}` },
  ]) {
    assert.ok(linkProblem(bad), JSON.stringify(bad).slice(0, 80));
  }
});

test("headingProblem refuses a repeated or overlong heading, and canSave follows", () => {
  const of = (...headings) => headings.map((heading) => ({ heading, links: [a] }));
  assert.equal(canSave(of("", "One", "Two")), true);
  assert.ok(headingProblem(of("One", " One "), 1));
  assert.ok(headingProblem(of("", ""), 1));
  assert.ok(headingProblem(of("x".repeat(41)), 0));
  assert.equal(canSave(of("One", "One")), false);
  assert.equal(canSave([{ heading: "", links: [{ label: "", url: "" }] }]), false);
});

test("moveSection swaps neighbours and stops at the ends", () => {
  const list = [{ heading: "1", links: [] }, { heading: "2", links: [] }];
  assert.deepEqual(moveSection(list, 0, 1).map((s) => s.heading), ["2", "1"]);
  assert.equal(moveSection(list, 0, -1), list);
  assert.equal(moveSection(list, 1, 1), list);
});

test("moveLink moves within a section, then into the next one at an edge", () => {
  const list = [{ heading: "1", links: [a, b] }, { heading: "2", links: [c] }];
  const names = (sections) => sections.map((s) => s.links.map((l) => l.label).join(""));
  assert.deepEqual(names(moveLink(list, 0, 0, 1)), ["BA", "C"]);
  assert.deepEqual(names(moveLink(list, 0, 1, 1)), ["A", "BC"]);
  assert.deepEqual(names(moveLink(list, 1, 0, -1)), ["ABC", ""]);
  assert.equal(moveLink(list, 0, 0, -1), list);
  assert.equal(moveLink(list, 1, 0, 1), list);
  assert.deepEqual(names(list), ["AB", "C"]);
});
