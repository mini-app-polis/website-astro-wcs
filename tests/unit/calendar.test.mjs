// The Locate page's calendar: Google's events as the page shows them, the
// Month and List views, and what the details say. Runs on Node's built-in
// type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dayLabel,
  dayOf,
  eventDays,
  eventWeeks,
  fetchMonth,
  isMonth,
  linkParts,
  plainText,
  timeOn,
  toEvent,
  whenText,
} from "../../src/lib/calendar.ts";

const CT = "America/Chicago";
const allDay = (summary, date, end) => ({ id: summary, summary, start: { date }, end: { date: end } });
const timed = (summary, start, end) => ({
  id: summary,
  summary,
  start: { dateTime: start },
  end: { dateTime: end },
});
const event = (raw) => toEvent(raw, CT);

test("an all-day event is on each of its days, not on Google's end date", () => {
  const open = event(allDay("The Open", "2026-11-25", "2026-11-30"));
  assert.deepEqual(open.days, ["2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
  assert.equal(whenText(open, CT), "Wednesday, November 25, 2026 – Sunday, November 29, 2026");
  assert.equal(timeOn(open, "2026-11-27", CT), "All day");

  const one = event(allDay("Workshop", "2027-01-16", "2027-01-17"));
  assert.deepEqual(one.days, ["2027-01-16"]);
  assert.equal(whenText(one, CT), "Saturday, January 16, 2027");
  assert.deepEqual(event({ ...allDay("No end", "2027-01-16"), end: undefined }).days, ["2027-01-16"]);
});

test("times are the calendar's, whatever zone the event was made in", () => {
  // 11 pm in New York, made there: 10 pm in Chicago, the same day.
  const set = event(timed("Deejaying", "2026-11-20T23:00:00-05:00", "2026-11-20T23:59:00-05:00"));
  assert.deepEqual(set.days, ["2026-11-20"]);
  assert.equal(timeOn(set, "2026-11-20", CT), "10 PM");
  assert.equal(whenText(set, CT), "Friday, November 20, 2026, 10 PM – 10:59 PM");
  assert.equal(dayOf(new Date("2027-01-01T03:00:00Z"), CT), "2026-12-31");
});

test("an event past midnight is on both days, one that ends at midnight on one", () => {
  const late = event(timed("Late night", "2027-01-16T22:30:00-06:00", "2027-01-17T01:00:00-06:00"));
  assert.deepEqual(late.days, ["2027-01-16", "2027-01-17"]);
  assert.equal(timeOn(late, "2027-01-16", CT), "10:30 PM");
  assert.equal(timeOn(late, "2027-01-17", CT), "Until 1 AM");
  assert.equal(whenText(late, CT), "Saturday, January 16, 2027, 10:30 PM – Sunday, January 17, 2027, 1 AM");

  const social = event(timed("Social", "2027-01-16T19:00:00-06:00", "2027-01-17T00:00:00-06:00"));
  assert.deepEqual(social.days, ["2027-01-16"]);
});

test("a day in the middle of a long event is all of it", () => {
  const camp = event(timed("Camp", "2027-01-15T18:00:00-06:00", "2027-01-17T12:00:00-06:00"));
  assert.equal(timeOn(camp, "2027-01-16", CT), "All day");
});

test("an event that is cancelled or has no start is left out; one with no title is not", () => {
  assert.equal(event({ ...allDay("Off", "2027-01-16", "2027-01-17"), status: "cancelled" }), null);
  assert.equal(event({ summary: "Broken" }), null);
  const bare = event({ start: { dateTime: "2027-01-16T19:00:00-06:00" } });
  assert.equal(bare.title, "Busy");
  assert.equal(whenText(bare, CT), "Saturday, January 16, 2027, 7 PM");
});

test("a link Google gives is used only when it is a web address", () => {
  const at = allDay("X", "2027-01-16", "2027-01-17");
  assert.equal(event({ ...at, htmlLink: "https://www.google.com/calendar/event?eid=1" }).link?.slice(0, 5), "https");
  assert.equal(event({ ...at, htmlLink: "javascript:alert(1)" }).link, null);
});

test("details keep their lines and links and lose their tags", () => {
  assert.equal(
    plainText('<p>Doors at 7 &amp; lesson at 8</p><br><a href="https://a.example/x">Tickets</a>&nbsp;&#39;til 9'),
    "Doors at 7 & lesson at 8\n\nTickets (https://a.example/x) 'til 9",
  );
  assert.equal(plainText('<a href="https://a.example">https://a.example</a>'), "https://a.example");
  assert.equal(plainText('<a href="https://a.example?a=1&amp;b=2"><b>Go</b></a>'), "Go (https://a.example?a=1&b=2)");
  assert.equal(plainText('<a href="https://a.example"></a> <a name="x">here</a>'), "https://a.example here");
  // Taking a tag out never makes another: what is left is text.
  assert.equal(plainText("<scr<b>ipt>alert(1)</scr</b>ipt>"), "ipt>alert(1)ipt>");
  assert.equal(plainText("under 5 < 6 &bogus; &#9999999999;"), "under 5 < 6 &bogus; &#9999999999;");
  assert.deepEqual(linkParts("See https://a.example/x). Bye"), [
    { text: "See " },
    { text: "https://a.example/x", href: "https://a.example/x" },
    { text: "). Bye" },
  ]);
  assert.deepEqual(linkParts("No links"), [{ text: "No links" }]);
  assert.deepEqual(linkParts(""), []);
});

const JANUARY = [
  allDay("New Year", "2026-12-31", "2027-01-02"),
  timed("Evening", "2027-01-15T19:00:00-06:00", "2027-01-15T21:00:00-06:00"),
  timed("Morning", "2027-01-15T09:00:00-06:00", "2027-01-15T10:00:00-06:00"),
  allDay("MADjam", "2027-01-15", "2027-01-18"),
  allDay("Later", "2027-01-31", "2027-02-03"),
].map(event);

test("the list has the month's days with events, all-day ones first", () => {
  const days = eventDays(JANUARY, "2027-01").map((d) => [d.key, d.events.map((e) => e.title)]);
  assert.deepEqual(days, [
    ["2027-01-01", ["New Year"]],
    ["2027-01-15", ["MADjam", "Morning", "Evening"]],
    ["2027-01-16", ["MADjam"]],
    ["2027-01-17", ["MADjam"]],
    ["2027-01-31", ["Later"]],
  ]);
  assert.deepEqual(eventDays([], "2027-01"), []);
});

test("the month has every day in weeks from Sunday, with its events", () => {
  const weeks = eventWeeks(JANUARY, "2027-01");
  assert.ok(weeks.every((week) => week.length === 7));
  // January 2027 starts on a Friday.
  assert.deepEqual(weeks[0].slice(0, 5), [null, null, null, null, null]);
  assert.equal(weeks[0][5].events[0].title, "New Year");
  assert.deepEqual(weeks[0][6], { key: "2027-01-02", events: [] });
  assert.equal(weeks[2][5].events.length, 3);
  assert.equal(weeks.flat().filter(Boolean).length, 31);
  assert.equal(dayLabel("2027-01-15"), "Friday, January 15");
});

test("a month is read whole, page by page", async () => {
  const asked = [];
  const pages = [
    { items: [allDay("One", "2027-01-02", "2027-01-03")], nextPageToken: "two" },
    { items: [allDay("Two", "2027-01-03", "2027-01-04"), { status: "cancelled" }] },
  ];
  const events = await fetchMonth("cal@group", "key", "2027-01", CT, async (url) => {
    asked.push(new URL(url));
    return new Response(JSON.stringify(pages[asked.length - 1]));
  });

  assert.deepEqual(events.map((e) => e.title), ["One", "Two"]);
  assert.equal(asked[0].pathname, "/calendar/v3/calendars/cal%40group/events");
  const first = asked[0].searchParams;
  assert.equal(first.get("key"), "key");
  assert.equal(first.get("singleEvents"), "true");
  // A day to spare on each side of the month.
  assert.equal(first.get("timeMin"), "2026-12-31T00:00:00.000Z");
  assert.equal(first.get("timeMax"), "2027-02-02T00:00:00.000Z");
  assert.equal(first.get("pageToken"), null);
  assert.equal(asked[1].searchParams.get("pageToken"), "two");
});

test("a month Google refuses is an error, not an empty month", async () => {
  const refuse = async () => new Response("{}", { status: 403 });
  await assert.rejects(fetchMonth("c", "k", "2027-01", CT, refuse), /403/);
});

test("only a real month is taken from a link", () => {
  assert.equal(isMonth("2027-01"), true);
  for (const value of ["", "2027-13", "2027-1", "1999-01", "2027-01-15", "next"]) assert.equal(isMonth(value), false);
});
