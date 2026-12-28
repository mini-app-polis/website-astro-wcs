// The guided booking flow's logic: choices, days and times in the visitor's
// chosen time zone, the month calendar, the request, and what a refusal tells
// the visitor. Runs on Node's built-in type stripping (Node >= 22.18).

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  book,
  bookingBody,
  bookingError,
  booksHere,
  choiceKey,
  choiceLengths,
  defaultOption,
  fetchAvailability,
  formatAmount,
  groupByDay,
  mergeAvailability,
  monthLabel,
  monthOf,
  monthWeeks,
  policyText,
  shiftMonth,
  startPayment,
  timeZoneChoices,
  timeZoneLabel,
  visitorTimeZone,
  whenText,
} from "../../src/lib/booking.ts";

const TYPE = {
  id: "wcs-you-come-to-me",
  title: "WCS lesson: you come to me",
  person: "Kaiano Levine",
  duration_minutes: 60,
  time_zone: "America/Chicago",
  refund_notice_hours: 24,
  late_refund_percent: 0,
  prices: [
    { id: "regular", label: "Regular", amount: 7000, currency: "usd" },
    { id: "cash", label: "Pay in cash", amount: 0, currency: "usd" },
  ],
};

function respond(status, body) {
  return async () => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

test("a choice with a booking type or lengths books here; one with a link links out", () => {
  assert.equal(booksHere({ label: "Here", typeId: "t" }), true);
  assert.equal(booksHere({ label: "Here", lengths: [{ label: "50 minutes", typeId: "t50" }] }), true);
  assert.equal(booksHere({ label: "There", href: "https://example.com" }), false);
});

test("a choice books its lengths, or its one type", () => {
  const lengths = [
    { label: "50 minutes", typeId: "t50" },
    { label: "25 minutes", typeId: "t25" },
  ];
  assert.deepEqual(choiceLengths({ label: "Two", lengths }), lengths);
  assert.deepEqual(choiceLengths({ label: "One", typeId: "t" }), [{ label: "", typeId: "t" }]);
});

test("several lengths' open times merge into one list, each start knowing its lengths", () => {
  const at = (h) => ({ starts_at: `2027-01-06T${h}:00:00Z`, ends_at: `2027-01-06T${h}:30:00Z` });
  const fifty = { type: { ...TYPE, id: "t50" }, slots: [at("20"), at("02")] };
  const twentyFive = { type: { ...TYPE, id: "t25" }, slots: [at("20"), at("21")] };
  const { slots, openAt } = mergeAvailability([fifty, twentyFive]);
  assert.deepEqual(
    slots.map((s) => s.starts_at),
    ["2027-01-06T02:00:00Z", "2027-01-06T20:00:00Z", "2027-01-06T21:00:00Z"],
  );
  assert.deepEqual(openAt.get("2027-01-06T20:00:00Z"), ["t50", "t25"]);
  assert.deepEqual(openAt.get("2027-01-06T21:00:00Z"), ["t25"]);
  assert.deepEqual(openAt.get("2027-01-06T02:00:00Z"), ["t50"]);
  assert.deepEqual(mergeAvailability([]), { slots: [], openAt: new Map() });
});

test("open times are grouped by day in the person's time zone, in order", () => {
  const days = groupByDay(
    [
      { starts_at: "2026-12-19T15:00:00Z", ends_at: "2026-12-19T16:00:00Z" },
      { starts_at: "2026-12-18T15:00:00Z", ends_at: "2026-12-18T16:00:00Z" },
      // 11pm on the 18th in Chicago, though the 19th in UTC.
      { starts_at: "2026-12-19T05:00:00Z", ends_at: "2026-12-19T06:00:00Z" },
    ],
    "America/Chicago",
  );
  assert.deepEqual(
    days.map((d) => [d.key, d.slots.map((s) => s.label)]),
    [
      ["2026-12-18", ["9:00 AM", "11:00 PM"]],
      ["2026-12-19", ["9:00 AM"]],
    ],
  );
  assert.equal(days[0].label, "Fri, Dec 18");
});

test("the first option is chosen first, and a type without options has none", () => {
  assert.equal(defaultOption(TYPE).id, "regular");
  assert.equal(defaultOption({ ...TYPE, prices: [] }), undefined);
  assert.equal(defaultOption({ ...TYPE, prices: undefined }), undefined);
});

test("an amount reads as money, and nothing reads as free", () => {
  assert.equal(formatAmount(7000, "usd"), "$70");
  assert.equal(formatAmount(7050, "usd"), "$70.50");
  assert.equal(formatAmount(0, "usd"), "Free");
});

test("the request trims what was typed and sends the option only when there is one", () => {
  const base = { startsAt: "2026-12-18T15:00:00Z", name: " Ann ", email: " ann@example.com ", turnstileToken: "tok" };
  assert.deepEqual(bookingBody({ ...base, optionId: "cash" }), {
    starts_at: "2026-12-18T15:00:00Z",
    name: "Ann",
    email: "ann@example.com",
    turnstile_token: "tok",
    option_id: "cash",
  });
  assert.equal("option_id" in bookingBody(base), false);
  assert.equal(bookingBody({ ...base, optionId: "regular", paymentIntentId: "pi_1" }).payment_intent_id, "pi_1");
  assert.equal("payment_intent_id" in bookingBody(base), false);
});

test("the request sends the address trimmed, and only when one was given", () => {
  const base = { startsAt: "2026-12-18T15:00:00Z", name: "Ann", email: "a@b.co", turnstileToken: "tok" };
  assert.equal(bookingBody({ ...base, address: "  12 Main St  " }).address, "12 Main St");
  assert.equal("address" in bookingBody(base), false);
  assert.equal("address" in bookingBody({ ...base, address: "   " }), false);
});

test("a refusal tells the visitor what to do", () => {
  assert.match(bookingError(409, "slot_taken"), /just taken/);
  assert.match(bookingError(400, "challenge_failed"), /spam check/);
  assert.match(bookingError(422, "address_required"), /where the lesson is/);
  assert.match(bookingError(422, "validation_error"), /name, email/);
  assert.match(bookingError(502, "booking_failed"), /contact page/);
  assert.match(bookingError(402, "payment_not_authorized"), /card was not approved/);
});

test("the cancellation policy reads as a sentence", () => {
  assert.equal(policyText(TYPE), "Cancel at least 24 hours ahead for a full refund; with less notice, no refund.");
  assert.match(policyText({ ...TYPE, late_refund_percent: 50 }), /a 50% refund/);
  assert.equal(policyText({ ...TYPE, refund_notice_hours: undefined }), null);
});

test("availability is read from the type's route", async () => {
  let asked = "";
  const fetcher = async (url) => {
    asked = url;
    return respond(200, { data: { type: TYPE, slots: [] } })();
  };
  const got = await fetchAvailability("https://api.example.com/", "wcs-you-come-to-me", fetcher);
  assert.equal(asked, "https://api.example.com/v1/booking/types/wcs-you-come-to-me/availability");
  assert.equal(got.type.title, TYPE.title);
  await assert.rejects(fetchAvailability("https://api.example.com", "x", respond(502, {})), /could not be loaded/);
});

test("a booking answers with its id, or why it was refused", async () => {
  const body = bookingBody({ startsAt: "2026-12-18T15:00:00Z", name: "Ann", email: "a@b.co", turnstileToken: "t", optionId: "cash" });
  const done = await book(
    "https://api.example.com",
    "wcs-you-come-to-me",
    body,
    respond(200, { data: { booking_id: "bk_1", starts_at: "2026-12-18T15:00:00Z", ends_at: "2026-12-18T16:00:00Z" } }),
  );
  assert.deepEqual(done, { ok: true, bookingId: "bk_1", startsAt: "2026-12-18T15:00:00Z", endsAt: "2026-12-18T16:00:00Z" });

  const taken = await book("https://api.example.com", "t", body, respond(409, { error: { code: "slot_taken" } }));
  assert.equal(taken.ok, false);
  assert.equal(taken.status, 409);
  assert.match(taken.message, /just taken/);

  const offline = await book("https://api.example.com", "t", body, async () => {
    throw new TypeError("network");
  });
  assert.equal(offline.ok, false);
});

test("a card payment is opened for the option and time, and says why when it cannot be", async () => {
  let sent = null;
  const fetcher = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return respond(200, {
      data: { payment_intent_id: "pi_1", client_secret: "pi_1_secret_x", publishable_key: "pk_test_x", amount: 7000, currency: "usd" },
    })();
  };
  const opened = await startPayment("https://api.example.com", "wcs-you-come-to-me", "regular", "2026-12-18T15:00:00Z", fetcher);
  assert.equal(sent.url, "https://api.example.com/v1/booking/types/wcs-you-come-to-me/payments");
  assert.deepEqual(sent.body, { option_id: "regular", starts_at: "2026-12-18T15:00:00Z" });
  assert.deepEqual(opened, {
    ok: true,
    paymentIntentId: "pi_1",
    clientSecret: "pi_1_secret_x",
    publishableKey: "pk_test_x",
    amount: 7000,
    currency: "usd",
  });

  const refused = await startPayment("https://api.example.com", "t", "cash", "x", respond(400, { error: { code: "no_payment_needed" } }));
  assert.equal(refused.ok, false);
  const offline = await startPayment("https://api.example.com", "t", "regular", "x", async () => {
    throw new TypeError("network");
  });
  assert.equal(offline.ok, false);
});

test("a month's calendar runs Sunday first, with blanks outside the month", () => {
  const weeks = monthWeeks("2027-01");
  // January 2027 starts on a Friday and has 31 days.
  assert.equal(weeks.length, 6);
  assert.deepEqual(weeks[0], [null, null, null, null, null, "2027-01-01", "2027-01-02"]);
  assert.equal(weeks[5][0], "2027-01-31");
  assert.deepEqual(weeks[5].slice(1), [null, null, null, null, null, null]);
  assert.ok(weeks.every((w) => w.length === 7));
  // February 2026 starts on a Sunday and fills exactly four weeks.
  assert.equal(monthWeeks("2026-02").length, 4);
});

test("months step across years and read as words", () => {
  assert.equal(monthOf("2026-12-18"), "2026-12");
  assert.equal(shiftMonth("2026-12", 1), "2027-01");
  assert.equal(shiftMonth("2027-01", -1), "2026-12");
  assert.equal(monthLabel("2027-01"), "January 2027");
});

test("the visitor picks from every time zone, their own and the person's included", () => {
  const zones = timeZoneChoices("America/Chicago", "Etc/Unknown-Zone");
  assert.ok(zones.includes("America/Chicago"));
  assert.ok(zones.includes("Etc/Unknown-Zone"));
  assert.ok(zones.includes("Europe/London"));
  assert.deepEqual(zones, [...zones].sort());
  assert.equal(new Set(zones).size, zones.length);
  assert.equal(timeZoneLabel("America/New_York"), "America/New York");
});

test("the visitor's own time zone is the browser's", () => {
  assert.equal(visitorTimeZone("America/Chicago"), Intl.DateTimeFormat().resolvedOptions().timeZone);
});

test("the same open time lands on the day and hour of the zone it is shown in", () => {
  const slots = [{ starts_at: "2026-12-19T05:00:00Z", ends_at: "2026-12-19T06:00:00Z" }];
  assert.deepEqual(
    groupByDay(slots, "America/Chicago").map((d) => [d.key, d.slots[0].label]),
    [["2026-12-18", "11:00 PM"]],
  );
  assert.deepEqual(
    groupByDay(slots, "America/New_York").map((d) => [d.key, d.slots[0].label]),
    [["2026-12-19", "12:00 AM"]],
  );
  assert.equal(whenText("2026-12-19T05:00:00Z", "America/New_York"), "Sat, Dec 19 at 12:00 AM");
});

test("a link names a place by its booking type, the first of several lengths", () => {
  assert.equal(choiceKey({ label: "Here", typeId: "wcs-here" }), "wcs-here");
  assert.equal(
    choiceKey({ label: "There", lengths: [{ label: "50", typeId: "wcs-50" }, { label: "25", typeId: "wcs-25" }] }),
    "wcs-50",
  );
  assert.equal(choiceKey({ label: "Away", href: "https://example.com" }), null);
});
