/**
 * The Locate page's calendar: reading a public Google Calendar from the
 * browser, and laying its events out by month and by day. No DOM here, so
 * tests/unit/calendar.test.mjs covers it.
 *
 * Days are keys ("2027-01-15") and months are too ("2027-01"), in the
 * calendar's one time zone, whatever zone the visitor is in.
 */
import { monthOf, monthWeeks, shiftMonth } from "./booking.ts";
import { safeUrl } from "./url.ts";

export { monthLabel, monthOf, shiftMonth } from "./booking.ts";

type GoogleDate = { date?: string; dateTime?: string };

/** An event as Google's Calendar API gives it. */
export type GoogleEvent = {
  id?: string;
  status?: string;
  summary?: string;
  location?: string;
  description?: string;
  htmlLink?: string;
  start?: GoogleDate;
  end?: GoogleDate;
};

/** An event as the calendar shows it. */
export type CalendarEvent = {
  id: string;
  title: string;
  allDay: boolean;
  /** Every day it is on, in order. */
  days: string[];
  /** Start and end, for an event with times. */
  startsAt: Date | null;
  endsAt: Date | null;
  location: string;
  details: string;
  link: string | null;
};

/** One day with its events, all-day ones first and then by start. */
export type EventDay = { key: string; events: CalendarEvent[] };

const DAY_MS = 86_400_000;
const PAGE_SIZE = 250;

/** The day ``at`` falls on in ``timeZone``. */
export function dayOf(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

function daysBetween(first: string, last: string): string[] {
  const days: string[] = [];
  const end = Date.parse(`${last}T00:00:00Z`);
  for (let at = Date.parse(`${first}T00:00:00Z`); at <= end; at += DAY_MS) {
    days.push(new Date(at).toISOString().slice(0, 10));
  }
  return days.length ? days : [first];
}

const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

/** Tags that end a line. */
const LINE_ENDS = new Set(["br", "/p", "/div", "/li"]);

/** Text with its HTML entities as the characters they stand for. */
function decoded(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const code = dec ? Number(dec) : Number.parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

/** An event's description as text. Google keeps HTML in it: line breaks and
 * the address behind each link are kept, every other tag is left out. It is
 * read once from start to end, keeping only what is between tags. The result
 * is still only text, for the page to escape as it does any other. */
export function plainText(html: string): string {
  let text = "";
  // The link being read: its address, and where its own text starts.
  let link: { href: string; from: number } | null = null;
  // Split on a group, so every odd piece is a tag.
  html.split(/(<\/?[a-z][^>]*>)/i).forEach((piece, index) => {
    if (index % 2 === 0) {
      text += decoded(piece);
      return;
    }
    const name = /^<(\/?[a-z][a-z0-9]*)/i.exec(piece)?.[1].toLowerCase() ?? "";
    if (LINE_ENDS.has(name)) text += "\n";
    const href = name === "a" ? /\bhref\s*=\s*["']([^"']*)["']/i.exec(piece)?.[1] : undefined;
    if (href) link = { href: decoded(href), from: text.length };
    if (name === "/a" && link) {
      const label = text.slice(link.from).trim();
      if (!label) text += link.href;
      else if (label !== link.href) text += ` (${link.href})`;
      link = null;
    }
  });
  return text.replace(/\n{3,}/g, "\n\n").trim();
}

export type TextPart = { text: string; href?: string };

/** Text split where its web addresses are, so the page can link them. */
export function linkParts(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let from = 0;
  for (const found of text.matchAll(/https?:\/\/[^\s<>"]+/g)) {
    const address = found[0].replace(/[.,;:!?)\]]+$/, "");
    const href = safeUrl(address);
    if (!href) continue;
    if (found.index > from) parts.push({ text: text.slice(from, found.index) });
    parts.push({ text: address, href });
    from = found.index + address.length;
  }
  if (from < text.length) parts.push({ text: text.slice(from) });
  return parts;
}

/** What the calendar shows for one of Google's events, or null for one that
 * is cancelled or has no start. */
export function toEvent(event: GoogleEvent, timeZone: string): CalendarEvent | null {
  if (event.status === "cancelled") return null;
  const shared = {
    title: event.summary?.trim() || "Busy",
    location: event.location?.trim() ?? "",
    details: plainText(event.description ?? ""),
    link: safeUrl(event.htmlLink),
  };
  const { date, dateTime } = event.start ?? {};
  if (date) {
    // Google's end date is the day after the last one.
    const after = event.end?.date ? Date.parse(`${event.end.date}T00:00:00Z`) : NaN;
    const last = Number.isNaN(after) ? date : new Date(after - DAY_MS).toISOString().slice(0, 10);
    return {
      ...shared,
      id: event.id ?? `${date} ${shared.title}`,
      allDay: true,
      days: daysBetween(date, last),
      startsAt: null,
      endsAt: null,
    };
  }
  const startsAt = new Date(dateTime ?? "");
  if (Number.isNaN(startsAt.getTime())) return null;
  const end = new Date(event.end?.dateTime ?? "");
  const endsAt = Number.isNaN(end.getTime()) || end <= startsAt ? null : end;
  // One that ends at midnight is not on the day that starts then.
  const last = endsAt ? new Date(endsAt.getTime() - 1) : startsAt;
  return {
    ...shared,
    id: event.id ?? `${dateTime} ${shared.title}`,
    allDay: false,
    days: daysBetween(dayOf(startsAt, timeZone), dayOf(last, timeZone)),
    startsAt,
    endsAt,
  };
}

/** True for a month key ("2027-01"), as a link may carry one. */
export function isMonth(value: string): boolean {
  return /^2\d{3}-(0[1-9]|1[0-2])$/.test(value);
}

/** The events of ``month``, read from Google. Throws when they cannot be. */
export async function fetchMonth(
  calendarId: string,
  apiKey: string,
  month: string,
  timeZone: string,
  fetcher: typeof fetch = fetch,
): Promise<CalendarEvent[]> {
  // A day more on each side covers every time zone; eventDays keeps the
  // month's own.
  const first = Date.parse(`${month}-01T00:00:00Z`);
  const next = Date.parse(`${shiftMonth(month, 1)}-01T00:00:00Z`);
  const events: CalendarEvent[] = [];
  let pageToken = "";
  do {
    const query = new URLSearchParams({
      key: apiKey,
      singleEvents: "true",
      orderBy: "startTime",
      maxResults: String(PAGE_SIZE),
      timeMin: new Date(first - DAY_MS).toISOString(),
      timeMax: new Date(next + DAY_MS).toISOString(),
      timeZone,
      ...(pageToken ? { pageToken } : {}),
    });
    const response = await fetcher(
      `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${query}`,
    );
    if (!response.ok) throw new Error(`Google Calendar answered ${response.status}`);
    const page: { items?: GoogleEvent[]; nextPageToken?: string } = await response.json();
    for (const item of page.items ?? []) {
      const event = toEvent(item, timeZone);
      if (event) events.push(event);
    }
    pageToken = page.nextPageToken ?? "";
  } while (pageToken);
  return events;
}

/** The days of ``month`` that have events: the List view. An event of
 * several days is on each of them. */
export function eventDays(events: CalendarEvent[], month: string): EventDay[] {
  const days = new Map<string, CalendarEvent[]>();
  for (const event of events) {
    for (const key of event.days) {
      if (monthOf(key) !== month) continue;
      days.set(key, [...(days.get(key) ?? []), event]);
    }
  }
  const at = (e: CalendarEvent) => e.startsAt?.getTime() ?? 0;
  return [...days.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, list]) => ({ key, events: list.sort((a, b) => at(a) - at(b)) }));
}

/** The weeks of ``month``, Sunday first, each day with its events: the Month
 * view. Null is a square before the first of the month or after the last. */
export function eventWeeks(events: CalendarEvent[], month: string): (EventDay | null)[][] {
  const held = new Map(eventDays(events, month).map((day) => [day.key, day]));
  return monthWeeks(month).map((week) =>
    week.map((key) => (key === null ? null : (held.get(key) ?? { key, events: [] }))),
  );
}

/** A day as the visitor reads it: "Friday, January 15". */
export function dayLabel(key: string, options: Intl.DateTimeFormatOptions = {}): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "long",
    month: "long",
    day: "numeric",
    ...options,
  }).format(new Date(`${key}T00:00:00Z`));
}

/** When an event is on ``key``, in a few characters: "7 PM", "7:30 PM",
 * "All day", or "Until 1 AM" on the last day of one that began earlier. */
export function timeOn(event: CalendarEvent, key: string, timeZone: string): string {
  if (event.allDay || !event.startsAt) return "All day";
  if (key === event.days[0]) return clock(event.startsAt, timeZone);
  const last = event.days[event.days.length - 1];
  return key === last && event.endsAt ? `Until ${clock(event.endsAt, timeZone)}` : "All day";
}

function clock(at: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-US", { timeZone, hour: "numeric", minute: "2-digit" })
    .format(at)
    .replace(":00", "")
    .replace(/\u202f/g, " ");
}

/** An event's whole date and time, for its details. */
export function whenText(event: CalendarEvent, timeZone: string): string {
  const full: Intl.DateTimeFormatOptions = { year: "numeric" };
  const first = event.days[0];
  const last = event.days[event.days.length - 1];
  if (event.allDay || !event.startsAt) {
    return first === last ? dayLabel(first, full) : `${dayLabel(first, full)} – ${dayLabel(last, full)}`;
  }
  const starts = `${dayLabel(first, full)}, ${clock(event.startsAt, timeZone)}`;
  if (!event.endsAt) return starts;
  const endDay = dayOf(event.endsAt, timeZone);
  const ends = clock(event.endsAt, timeZone);
  return endDay === first ? `${starts} – ${ends}` : `${starts} – ${dayLabel(endDay, full)}, ${ends}`;
}
