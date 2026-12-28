/** @jsxImportSource preact */
import { useEffect, useRef, useState } from "preact/hooks";
import {
  dayLabel,
  dayOf,
  eventDays,
  eventWeeks,
  fetchMonth,
  isMonth,
  linkParts,
  monthLabel,
  monthOf,
  shiftMonth,
  timeOn,
  whenText,
  type CalendarEvent,
  type EventDay,
} from "../lib/calendar";
import { readParam, writeParams } from "../lib/url-state";

// Where Kaiano is dancing and DJing, from a public Google Calendar the browser
// reads itself. A Month and a List view of one month at a time. An event opens
// a dialog with its details; so does a day, with its events, where the month's
// square has no room for them (a phone, or a busy day).
//
// The URL keeps the view picked, a month other than this one, and the event
// that is open with its month, so any of them can be linked. Rendered in the
// browser only, so the first state can come from it.

type Props = {
  calendarId: string;
  apiKey: string;
  timeZone: string;
  /** Google's own page for the calendar, when it cannot be shown here. */
  fallbackHref: string;
};

type View = "month" | "list";
type Opened = { event: CalendarEvent; from?: EventDay } | { day: EventDay };

/** Events a square has room for before it says how many more there are. */
const PER_DAY = 3;
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const PILL =
  "rounded-full border border-white/[0.07] bg-surface px-3 py-1 font-mono text-xs transition-colors hover:border-white/15 hover:text-slate-100 aria-pressed:border-accent aria-pressed:bg-accent/15 aria-pressed:text-accent";
const ROW =
  "flex w-full items-baseline gap-4 rounded-xl border border-white/10 bg-white/[0.02] px-4 py-3 text-left text-sm transition-colors hover:border-white/20 hover:bg-white/[0.04]";
const LINK = "text-accent underline-offset-4 hover:underline";

export default function EventCalendar({ calendarId, apiKey, timeZone, fallbackHref }: Props) {
  const today = dayOf(new Date(), timeZone);
  const [view, setView] = useState<View>(
    () =>
      (readParam("view", ["month", "list"]) as View | "") ||
      (window.matchMedia("(min-width: 640px)").matches ? "month" : "list"),
  );
  const [month, setMonth] = useState(() => {
    const asked = readParam("month");
    return isMonth(asked) ? asked : monthOf(today);
  });
  // The event a link names, until its month has been read.
  const linked = useRef(readParam("event"));
  const [events, setEvents] = useState<CalendarEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [showPast, setShowPast] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const read = useRef(new Map<string, CalendarEvent[]>());
  const dialogEl = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const kept = read.current.get(month);
    setFailed(false);
    setEvents(kept ?? null);
    if (kept) return;
    // Another month can be asked for before this one is answered.
    let current = true;
    fetchMonth(calendarId, apiKey, month, timeZone).then(
      (found) => {
        read.current.set(month, found);
        if (current) setEvents(found);
      },
      () => current && setFailed(true),
    );
    return () => {
      current = false;
    };
  }, [month, attempt]);

  useEffect(() => {
    const dialog = dialogEl.current;
    if (opened && !dialog?.open) dialog?.showModal();
  }, [opened]);

  useEffect(() => {
    if (!events || !linked.current) return;
    const event = events.find((e) => e.id === linked.current);
    linked.current = "";
    if (event) setOpened({ event });
  }, [events]);

  const openId = opened && "event" in opened ? opened.event.id : linked.current;
  useEffect(() => {
    writeParams({ event: openId, month: openId || month !== monthOf(today) ? month : null });
  }, [openId, month, events]);

  function pickView(next: View) {
    setView(next);
    writeParams({ view: next });
  }

  const days = events ? eventDays(events, month) : [];
  const past = showPast ? [] : days.filter((day) => day.key < today && month === monthOf(today));
  const listed = days.filter((day) => !past.includes(day));

  const rows = (day: EventDay, from?: EventDay) => (
    <ul class="space-y-2">
      {day.events.map((event) => (
        <li key={event.id}>
          <button type="button" class={ROW} onClick={() => setOpened({ event, from })}>
            <span class="w-20 shrink-0 font-mono text-xs text-accent">{timeOn(event, day.key, timeZone)}</span>
            <span class="min-w-0">
              <span class="block font-medium">{event.title}</span>
              {event.location && <span class="mt-0.5 block text-xs text-slate-400">{event.location}</span>}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );

  const square = (day: EventDay | null, index: number) => {
    if (!day) return <div key={index} role="gridcell" class="bg-white/[0.01]" />;
    const more = day.events.length - PER_DAY;
    const count = `${day.events.length} ${day.events.length === 1 ? "event" : "events"}`;
    return (
      <div
        key={index}
        role="gridcell"
        aria-current={day.key === today ? "date" : undefined}
        class={`relative min-h-14 min-w-0 p-1 sm:min-h-28 sm:p-1.5 ${day.key < today ? "opacity-60" : ""}`}
      >
        <span
          class={`inline-flex size-6 items-center justify-center rounded-full font-mono text-xs ${
            day.key === today ? "bg-accent font-semibold text-black" : "text-slate-400"
          }`}
        >
          {Number(day.key.slice(8))}
        </span>
        {day.events.length > 0 && (
          <>
            <button
              type="button"
              aria-label={`${dayLabel(day.key)}: ${count}`}
              class="absolute inset-0 flex items-end justify-center gap-1 pb-2 sm:hidden"
              onClick={() => setOpened({ day })}
            >
              {day.events.slice(0, PER_DAY).map((event) => (
                <span key={event.id} class="size-1.5 rounded-full bg-accent" />
              ))}
            </button>
            <div class="mt-1 hidden space-y-1 sm:block">
              {day.events.slice(0, PER_DAY).map((event) => (
                <button
                  key={event.id}
                  type="button"
                  title={event.title}
                  class={`block w-full truncate rounded px-1.5 py-0.5 text-left text-xs transition-colors ${
                    event.allDay
                      ? "bg-accent/20 text-emerald-200 hover:bg-accent/30"
                      : "bg-white/[0.05] text-slate-200 hover:bg-white/10"
                  }`}
                  onClick={() => setOpened({ event })}
                >
                  {!event.allDay && (
                    <span class="mr-1 font-mono text-[0.65rem] text-accent">{timeOn(event, day.key, timeZone)}</span>
                  )}
                  {event.title}
                </button>
              ))}
              {more > 0 && (
                <button
                  type="button"
                  aria-label={`${dayLabel(day.key)}: all ${count}`}
                  class="px-1.5 text-xs text-slate-400 hover:text-accent"
                  onClick={() => setOpened({ day })}
                >
                  +{more} more
                </button>
              )}
            </div>
          </>
        )}
      </div>
    );
  };

  const monthView = (
    <div role="grid" aria-label={monthLabel(month)}>
      <div role="row" class="grid grid-cols-7 border-b border-white/10">
        {WEEKDAYS.map((name) => (
          <div key={name} role="columnheader" class="py-2 text-center font-mono text-xs text-slate-500">
            {name}
          </div>
        ))}
      </div>
      {eventWeeks(events ?? [], month).map((week, index) => (
        <div
          key={index}
          role="row"
          class="grid grid-cols-7 divide-x divide-white/[0.06] border-b border-white/[0.06] last:border-b-0"
        >
          {week.map(square)}
        </div>
      ))}
    </div>
  );

  const listView = (
    <div class="space-y-6 p-4 sm:p-6">
      {past.length > 0 && (
        <button type="button" class={`text-xs ${LINK}`} onClick={() => setShowPast(true)}>
          Show earlier this month
        </button>
      )}
      {listed.map((day) => (
        <section key={day.key} class={day.key < today ? "opacity-60" : ""}>
          <h3 class="mb-2 text-sm font-semibold text-slate-300">
            {dayLabel(day.key)}
            {day.key === today && <span class="ml-2 font-mono text-xs text-accent">Today</span>}
          </h3>
          {rows(day)}
        </section>
      ))}
    </div>
  );

  let message = null;
  if (failed) {
    message = (
      <>
        The calendar could not be loaded.{" "}
        <button type="button" class={LINK} onClick={() => setAttempt(attempt + 1)}>
          Try again
        </button>{" "}
        or{" "}
        <a class={LINK} href={fallbackHref} target="_blank" rel="noopener noreferrer">
          open it on Google Calendar
        </a>
        .
      </>
    );
  } else if (!events) {
    message = "Loading events…";
  } else if (!days.length) {
    message = `No events in ${monthLabel(month)}.`;
  } else if (view === "list" && !listed.length) {
    message = `No more events in ${monthLabel(month)}.`;
  }

  const event = opened && "event" in opened ? opened.event : null;
  const from = opened && "event" in opened ? opened.from : undefined;
  const day = opened && "day" in opened ? opened.day : null;

  return (
    <div>
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <h2 aria-live="polite" class="mr-auto font-serif text-2xl font-black italic">
          {monthLabel(month)}
        </h2>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class={PILL}
            aria-label="Previous month"
            onClick={() => setMonth(shiftMonth(month, -1))}
          >
            ‹
          </button>
          <button type="button" class={PILL} onClick={() => setMonth(monthOf(today))}>
            Today
          </button>
          <button type="button" class={PILL} aria-label="Next month" onClick={() => setMonth(shiftMonth(month, 1))}>
            ›
          </button>
        </div>
        <div class="flex items-center gap-2" role="group" aria-label="View">
          <button type="button" class={PILL} aria-pressed={view === "month"} onClick={() => pickView("month")}>
            Month
          </button>
          <button type="button" class={PILL} aria-pressed={view === "list"} onClick={() => pickView("list")}>
            List
          </button>
        </div>
      </div>

      <div
        aria-busy={!events && !failed}
        class="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]"
      >
        <p role="status" class={message ? "px-4 py-6 text-center text-sm text-slate-400" : "sr-only"}>
          {message}
        </p>
        {events && view === "month" && monthView}
        {events && view === "list" && days.length > 0 && listView}
      </div>

      <dialog
        ref={dialogEl}
        aria-label={event ? event.title : day ? dayLabel(day.key) : "Event"}
        class="m-auto max-h-[90vh] w-[min(34rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-6 text-slate-100 backdrop:bg-black/70"
        onClose={() => setOpened(null)}
        onClick={(e) => {
          if (e.target === dialogEl.current) dialogEl.current?.close();
        }}
      >
        <div class="mb-4 flex items-start justify-between gap-4">
          <p class="font-serif text-xl font-black italic">{event ? event.title : day && dayLabel(day.key)}</p>
          <button
            type="button"
            aria-label="Close"
            class="font-mono text-sm text-slate-500 hover:text-accent"
            onClick={() => dialogEl.current?.close()}
          >
            ✕
          </button>
        </div>
        {day && rows(day, day)}
        {event && (
          <div class="space-y-3 text-sm">
            <p class="font-medium text-accent">{whenText(event, timeZone)}</p>
            {event.location && <p class="whitespace-pre-line text-slate-300">{event.location}</p>}
            {event.details && (
              <p class="whitespace-pre-line break-words text-slate-300">
                {linkParts(event.details).map((part, index) =>
                  part.href ? (
                    <a key={index} class={LINK} href={part.href} target="_blank" rel="noopener noreferrer">
                      {part.text}
                    </a>
                  ) : (
                    part.text
                  ),
                )}
              </p>
            )}
            <p class="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs">
              {from && (
                <button type="button" class={LINK} onClick={() => setOpened({ day: from })}>
                  ‹ {dayLabel(from.key)}
                </button>
              )}
              {event.link && (
                <a class={LINK} href={event.link} target="_blank" rel="noopener noreferrer">
                  View on Google Calendar
                </a>
              )}
            </p>
          </div>
        )}
      </dialog>
    </div>
  );
}
