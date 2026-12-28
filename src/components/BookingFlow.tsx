/** @jsxImportSource preact */
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import {
  book,
  bookingBody,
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
  type Availability,
  type Choice,
  type PriceOption,
} from "../lib/booking";
import { readParam, writeParams } from "../lib/url-state";

// The guided booking flow (VN-7): one button on the page opens a dialog that
// goes a step at a time. First where the lesson is: a choice with a booking
// type here goes on to its open times and a short form, booked through the
// API; one without links to its own booking page. Each step, once answered,
// folds to one line with a way to change it. Closing the dialog (its close
// button, Escape or a click outside it) starts over; it stays open while a
// booking is being made. The place is in the URL (?lesson=), so a link can open
// the dialog on it.
//
// A place may offer more than one length (each its own booking type): their
// open times show as one calendar, and once a time is chosen the visitor
// picks among the lengths open then. A place with one length skips that.
//
// A type's price options are offered once a time is chosen. A free option
// books straight away. A paid one opens a card payment first: the API holds
// the card for the amount (nothing is charged), Stripe's card field takes the
// card, and the booking captures it once YouCanBookMe confirms. If the time
// was taken meanwhile, the API releases the hold. Card details go to Stripe
// only, never to this site or the API.
//
// Open times are picked as YouCanBookMe lays them out: a month calendar where
// the days with open times can be chosen (the first is chosen to start), and
// that day's times beside it. They are shown in the visitor's own time zone,
// which they can change.
//
// Turnstile and Stripe.js are loaded only when needed, and their widgets are
// rendered explicitly.

type Props = {
  apiBase: string;
  turnstileSiteKey: string;
  question: string;
  choices: Choice[];
};

type TurnstileApi = {
  render: (el: HTMLElement, opts: Record<string, unknown>) => string;
  reset: (id: string) => void;
  remove: (id: string) => void;
};

type StripeElements = {
  create: (kind: string, opts?: object) => { mount: (el: HTMLElement) => void; destroy: () => void };
};
type StripeApi = {
  elements: (opts: object) => StripeElements;
  confirmPayment: (opts: object) => Promise<{
    error?: { message?: string };
    paymentIntent?: { id: string; status: string };
  }>;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
    Stripe?: (key: string) => StripeApi;
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const STRIPE_SRC = "https://js.stripe.com/v3/";

const CARD =
  "rounded-xl border border-white/10 bg-white/[0.02] px-5 py-4 text-left text-sm font-medium transition-colors hover:border-white/20 hover:bg-white/[0.04] hover:text-accent";
const TIME =
  "w-full rounded-lg border border-white/15 bg-white/[0.03] px-3 py-2 font-mono text-sm text-slate-200 transition-colors hover:border-accent hover:text-accent";
const DAY =
  "rounded-lg border border-white/15 py-2 font-mono text-xs text-slate-100 transition-colors hover:border-accent hover:text-accent";
const DAY_CHOSEN = "rounded-lg border border-accent bg-accent py-2 font-mono text-xs font-semibold text-black";
const NAV =
  "rounded-full px-2 font-mono text-sm text-slate-400 transition-colors hover:text-accent disabled:opacity-30 disabled:hover:text-slate-400";
const SELECT =
  "max-w-[14rem] rounded-lg border border-white/10 bg-slate-950 px-2 py-1 text-xs text-slate-200 focus:border-white/25 focus:outline-none";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const INPUT =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-white/25 focus:outline-none";
const SUBMIT =
  "inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 font-mono text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50";

function loadScript<T>(src: string, ready: () => T | undefined): Promise<T> {
  const now = ready();
  if (now) return Promise.resolve(now);
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${src}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = src;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", () => {
      const api = ready();
      if (api) resolve(api);
      else reject(new Error(`${src} did not load`));
    });
    script.addEventListener("error", () => reject(new Error(`${src} did not load`)));
  });
}

export default function BookingFlow({ apiBase, turnstileSiteKey, question, choices }: Props) {
  const [open, setOpen] = useState(false);
  const [placeIndex, setPlaceIndex] = useState<number | null>(null);
  const [availabilities, setAvailabilities] = useState<Availability[] | null>(null);
  // The length chosen for the time; unset, the first open then.
  const [lengthId, setLengthId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState("");
  const [startsAt, setStartsAt] = useState<string | null>(null);
  // The visitor's pick of time zone, day and month shown; unset, their own
  // zone, the first open day and its month.
  const [zone, setZone] = useState<string | null>(null);
  const [dayKey, setDayKey] = useState<string | null>(null);
  const [month, setMonth] = useState<string | null>(null);
  const [option, setOption] = useState<PriceOption | undefined>(undefined);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [address, setAddress] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [booked, setBooked] = useState<string | null>(null);
  const [paymentId, setPaymentId] = useState<string | null>(null);
  const dialogEl = useRef<HTMLDialogElement>(null);
  const widgetEl = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const cardEl = useRef<HTMLDivElement>(null);
  const stripe = useRef<{ api: StripeApi; elements: StripeElements; destroy: () => void } | null>(null);

  const paid = !!option && option.amount > 0;

  const place = placeIndex === null ? undefined : choices[placeIndex];
  const chosen = place && booksHere(place) ? place : undefined;
  const lengths = chosen ? choiceLengths(chosen) : [];
  const merged = availabilities ? mergeAvailability(availabilities) : null;
  const openTypes = startsAt && merged ? (merged.openAt.get(startsAt) ?? []) : [];
  const typeId = (lengthId && openTypes.includes(lengthId) ? lengthId : openTypes[0]) ?? lengths[0]?.typeId ?? null;
  const availability = availabilities
    ? (availabilities.find((a) => a.type.id === typeId) ?? availabilities[0] ?? null)
    : null;

  async function load() {
    if (!chosen) return;
    setLoadError("");
    setAvailabilities(null);
    try {
      setAvailabilities(await Promise.all(lengths.map((l) => fetchAvailability(apiBase, l.typeId))));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    void load();
  }, [placeIndex]);

  // Each length has its own rates: another length starts from its first.
  useEffect(() => {
    setOption(availability ? defaultOption(availability.type) : undefined);
  }, [availability?.type.id]);

  function pickTime(at: string | null) {
    setStartsAt(at);
    setLengthId(null);
  }

  useEffect(() => {
    const dialog = dialogEl.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  useEffect(() => {
    const asked = readParam("lesson");
    const index = asked ? choices.findIndex((c) => choiceKey(c) === asked) : -1;
    if (index < 0) return;
    setPlaceIndex(index);
    setOpen(true);
  }, []);

  function pickPlace(index: number) {
    setPlaceIndex(index);
    writeParams({ lesson: choiceKey(choices[index]) });
  }

  // Another place: its times and form start fresh.
  function changePlace() {
    setPlaceIndex(null);
    writeParams({ lesson: null });
    pickTime(null);
    setDayKey(null);
    setMonth(null);
    setError("");
    setAvailabilities(null);
  }

  // Closing starts over: the next opening starts from the first step.
  function close() {
    setOpen(false);
    setPlaceIndex(null);
    writeParams({ lesson: null });
    pickTime(null);
    setDayKey(null);
    setMonth(null);
    setError("");
    setBooked(null);
    setAvailabilities(null);
  }

  // The challenge belongs to the form for one time: shown with it, removed with it.
  useEffect(() => {
    if (!startsAt || !widgetEl.current) return;
    let cancelled = false;
    loadScript(TURNSTILE_SRC, () => window.turnstile)
      .then((api) => {
        if (cancelled || !widgetEl.current) return;
        widgetId.current = api.render(widgetEl.current, {
          sitekey: turnstileSiteKey,
          theme: "dark",
          callback: (value: string) => setToken(value),
          "expired-callback": () => setToken(""),
        });
      })
      .catch(() => setError("The spam check could not load. Refresh and try again."));
    return () => {
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
      setToken("");
    };
  }, [startsAt]);

  // A card payment belongs to one time and one option: a change drops it.
  function dropPayment() {
    stripe.current?.destroy();
    stripe.current = null;
    setPaymentId(null);
  }

  useEffect(() => dropPayment, [startsAt, typeId, option?.id]);

  function resetChallenge() {
    setToken("");
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }

  async function openCard() {
    if (!typeId || !startsAt || !option || !cardEl.current) return;
    setBusy(true);
    setError("");
    const opened = await startPayment(apiBase, typeId, option.id, startsAt);
    if (!opened.ok) {
      setBusy(false);
      setError(opened.message);
      return;
    }
    try {
      const factory = await loadScript(STRIPE_SRC, () => window.Stripe);
      const api = factory(opened.publishableKey);
      const elements = api.elements({ clientSecret: opened.clientSecret, appearance: { theme: "night" } });
      const card = elements.create("payment");
      card.mount(cardEl.current);
      stripe.current = { api, elements, destroy: () => card.destroy() };
      setPaymentId(opened.paymentIntentId);
    } catch {
      setError("The card form could not load. Refresh and try again.");
    }
    setBusy(false);
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (!availability || !startsAt || !typeId) return;
    if (!name.trim() || !email.trim()) {
      setError("Fill in your name and email.");
      return;
    }
    if (availability.type.asks_address && !address.trim()) {
      setError("Say where the lesson is.");
      return;
    }
    if (!token) {
      setError("Complete the spam check first.");
      return;
    }
    if (paid && (!paymentId || !stripe.current)) {
      setError("Enter your card first.");
      return;
    }
    setBusy(true);
    setError("");
    if (paid && stripe.current) {
      // Stripe holds the card for the amount; the booking below captures it.
      const confirmed = await stripe.current.api.confirmPayment({
        elements: stripe.current.elements,
        redirect: "if_required",
        confirmParams: { payment_method_data: { billing_details: { name: name.trim(), email: email.trim() } } },
      });
      if (confirmed.error || confirmed.paymentIntent?.status !== "requires_capture") {
        setBusy(false);
        setError(confirmed.error?.message ?? "The card was not approved. Check it and try again.");
        return;
      }
    }
    const result = await book(
      apiBase,
      typeId,
      bookingBody({
        startsAt,
        name,
        email,
        turnstileToken: token,
        optionId: option?.id,
        paymentIntentId: paid ? (paymentId ?? undefined) : undefined,
        address: availability.type.asks_address ? address : undefined,
      }),
    );
    setBusy(false);
    if (result.ok) {
      setBooked(result.startsAt);
      return;
    }
    setError(result.message);
    resetChallenge();
    if (paid) dropPayment();
    if (result.status === 409) {
      pickTime(null);
      setDayKey(null);
      setMonth(null);
      void load();
    }
  }

  const timeZone = zone ?? (availability ? visitorTimeZone(availability.type.time_zone) : "UTC");
  const zones = useMemo(
    () => (availability ? timeZoneChoices(timeZone, availability.type.time_zone) : [timeZone]),
    [availability, timeZone],
  );

  const confirmation = booked && availability && (
    <div class="rounded-xl border border-accent/40 bg-accent/5 px-5 py-4 text-sm" role="status">
      <p class="font-medium text-slate-100">
        Booked: {availability.type.title}, {whenText(booked, timeZone)}.
      </p>
      <p class="mt-1 text-slate-400">
        {paid && option ? `Your card was charged ${formatAmount(option.amount, option.currency)}. ` : ""}A confirmation
        is on its way to {email.trim()}.
      </p>
    </div>
  );

  const question_ = chosen ? (
    <p class="text-sm text-slate-300">
      {chosen.label}
      <button type="button" class="ml-2 font-mono text-xs text-slate-500 hover:text-accent" onClick={changePlace}>
        change
      </button>
    </p>
  ) : (
    <div class="space-y-3">
      <p class="text-sm text-slate-300">{question}</p>
      <div class="grid gap-3">
        {choices.map((choice, i) =>
          booksHere(choice) ? (
            <button type="button" class={CARD} onClick={() => pickPlace(i)}>
              {choice.label}
              {choice.detail && <span class="mt-1 block text-xs font-light text-slate-400">{choice.detail}</span>}
            </button>
          ) : (
            <a href={choice.href} target="_blank" rel="noreferrer" class={CARD}>
              {choice.label} <span class="ml-1 font-mono text-slate-500">↗</span>
              {choice.detail && <span class="mt-1 block text-xs font-light text-slate-400">{choice.detail}</span>}
            </a>
          ),
        )}
      </div>
    </div>
  );

  const days = merged ? groupByDay(merged.slots, timeZone) : [];
  const day = days.find((d) => d.key === dayKey) ?? days[0];
  const shown = month ?? (day ? monthOf(day.key) : null);
  const firstMonth = days.length ? monthOf(days[0].key) : null;
  const lastMonth = days.length ? monthOf(days[days.length - 1].key) : null;
  const byKey = new Map(days.map((d) => [d.key, d]));

  // Another month shows its first open day's times, when it has one.
  function showMonth(next: string) {
    setMonth(next);
    const first = days.find((d) => monthOf(d.key) === next);
    if (first) setDayKey(first.key);
  }

  function changeZone(next: string) {
    setZone(next);
    setDayKey(null);
    setMonth(null);
  }

  const picker = day && shown && (
    <div class="grid gap-6 sm:grid-cols-[1fr_9rem]">
      <div>
        <div class="mb-3 flex items-center justify-between">
          <button
            type="button"
            aria-label="Previous month"
            class={NAV}
            disabled={!firstMonth || shown <= firstMonth}
            onClick={() => showMonth(shiftMonth(shown, -1))}
          >
            ‹
          </button>
          <p class="text-sm font-medium text-slate-100">{monthLabel(shown)}</p>
          <button
            type="button"
            aria-label="Next month"
            class={NAV}
            disabled={!lastMonth || shown >= lastMonth}
            onClick={() => showMonth(shiftMonth(shown, 1))}
          >
            ›
          </button>
        </div>
        <div class="grid grid-cols-7 gap-1 text-center">
          {WEEKDAYS.map((w) => (
            <p class="pb-1 font-mono text-[10px] uppercase tracking-widest text-slate-500">{w.slice(0, 2)}</p>
          ))}
          {monthWeeks(shown)
            .flat()
            .map((key) => {
              if (!key) return <span></span>;
              const open = byKey.get(key);
              const n = Number(key.slice(8));
              if (!open) return <span class="py-2 font-mono text-xs text-slate-600">{n}</span>;
              const chosen = key === day.key;
              return (
                <button
                  type="button"
                  aria-label={open.label}
                  aria-pressed={chosen}
                  class={chosen ? DAY_CHOSEN : DAY}
                  onClick={() => setDayKey(key)}
                >
                  {n}
                </button>
              );
            })}
        </div>
      </div>
      <div class="space-y-2">
        <p class="font-mono text-xs uppercase tracking-widest text-slate-500">{day.label}</p>
        <div class="grid max-h-72 gap-2 overflow-y-auto">
          {day.slots.map((slot) => (
            <button type="button" class={TIME} onClick={() => pickTime(slot.starts_at)}>
              {slot.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
  const policy = availability ? policyText(availability.type) : null;
  const prices = availability?.type.prices ?? [];

  const flow = (
    <div class="space-y-5">
      {loadError && <p class="text-sm text-red-400">{loadError}</p>}
      {!availability && !loadError && <p class="text-sm text-slate-400">Loading open times…</p>}

      {availability && (
        <div class="space-y-4">
          <div>
            {lengths.length > 1 ? (
              <p class="text-xs text-slate-400">
                {lengths.map((l) => l.label).join(" or ")} with {availability.type.person}
              </p>
            ) : (
              <>
                <p class="text-sm font-medium text-slate-100">{availability.type.title}</p>
                <p class="text-xs text-slate-400">
                  {availability.type.duration_minutes} minutes with {availability.type.person}
                </p>
              </>
            )}
          </div>

          <div>
            <label class="flex items-center gap-2 text-xs text-slate-400">
              Time zone
              <select
                class={SELECT}
                value={timeZone}
                disabled={!!startsAt}
                onChange={(e) => changeZone((e.target as HTMLSelectElement).value)}
              >
                {zones.map((z) => (
                  <option value={z}>{timeZoneLabel(z)}</option>
                ))}
              </select>
            </label>
          </div>

          {days.length === 0 && (
            <p class="text-sm text-slate-400">No open times right now. Check back soon, or use the contact page.</p>
          )}

          {!startsAt && picker}

          {startsAt && (
            <form class="space-y-3" onSubmit={submit}>
              <p class="text-sm text-slate-300">
                {whenText(startsAt, timeZone)} <span class="text-slate-500">({timeZoneLabel(timeZone)})</span>{" "}
                <button
                  type="button"
                  class="ml-2 font-mono text-xs text-slate-500 hover:text-accent"
                  onClick={() => pickTime(null)}
                >
                  change
                </button>
              </p>
              {lengths.length > 1 && (
                <fieldset class="space-y-2">
                  <legend class="mb-1 text-xs text-slate-400">Length</legend>
                  {lengths
                    .filter((l) => openTypes.includes(l.typeId))
                    .map((l) => (
                      <label class="flex cursor-pointer items-center gap-3 text-sm text-slate-200">
                        <input
                          type="radio"
                          name="length"
                          checked={typeId === l.typeId}
                          onChange={() => setLengthId(l.typeId)}
                        />
                        <span>{l.label}</span>
                      </label>
                    ))}
                </fieldset>
              )}
              <input
                class={INPUT}
                placeholder="Your name"
                value={name}
                onInput={(e) => setName((e.target as HTMLInputElement).value)}
                required
              />
              <input
                class={INPUT}
                type="email"
                placeholder="Your email"
                value={email}
                onInput={(e) => setEmail((e.target as HTMLInputElement).value)}
                required
              />
              {availability.type.asks_address && (
                <input
                  class={INPUT}
                  placeholder="Where the lesson is (address)"
                  autocomplete="street-address"
                  value={address}
                  onInput={(e) => setAddress((e.target as HTMLInputElement).value)}
                  required
                />
              )}

              {prices.length > 0 && (
                <fieldset class="space-y-2">
                  <legend class="mb-1 text-xs text-slate-400">Rate</legend>
                  {prices.map((p) => (
                    <label class="flex cursor-pointer items-center gap-3 text-sm text-slate-200">
                      <input type="radio" name="rate" checked={option?.id === p.id} onChange={() => setOption(p)} />
                      <span>{p.label}</span>
                      <span class="font-mono text-accent">{formatAmount(p.amount, p.currency)}</span>
                    </label>
                  ))}
                </fieldset>
              )}

              {option && !paid && <p class="text-xs text-slate-500">Payment is in cash at the start of the lesson.</p>}
              {paid && option && (
                <div class="space-y-2">
                  <div ref={cardEl}></div>
                  {!paymentId && (
                    <button type="button" class={SUBMIT} disabled={busy} onClick={openCard}>
                      {busy ? "Loading…" : `Pay ${formatAmount(option.amount, option.currency)} by card →`}
                    </button>
                  )}
                  {paymentId && (
                    <p class="text-xs text-slate-500">Your card is charged only once the booking is confirmed.</p>
                  )}
                </div>
              )}
              {policy && <p class="text-xs text-slate-500">{policy}</p>}
              <div ref={widgetEl}></div>
              {(!paid || paymentId) && (
                <button type="submit" disabled={busy} class={SUBMIT}>
                  {busy ? "Booking…" : "Book →"}
                </button>
              )}
            </form>
          )}
          {error && (
            <p class="text-sm text-red-400" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div>
      <button type="button" class={SUBMIT} onClick={() => setOpen(true)}>
        Book a lesson →
      </button>
      <dialog
        ref={dialogEl}
        aria-label="Book a lesson"
        class="m-auto max-h-[90vh] w-[min(40rem,calc(100%-2rem))] overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 p-6 text-slate-100 backdrop:bg-black/70"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
        onClose={close}
        onClick={(e) => {
          // A click on the backdrop lands on the dialog itself.
          if (e.target === dialogEl.current && !busy) dialogEl.current?.close();
        }}
      >
        <div class="mb-4 flex items-center justify-between">
          <p class="font-serif text-lg font-black italic">Book a lesson</p>
          <button
            type="button"
            aria-label="Close"
            disabled={busy}
            class="font-mono text-sm text-slate-500 hover:text-accent disabled:opacity-50"
            onClick={() => dialogEl.current?.close()}
          >
            ✕
          </button>
        </div>
        {confirmation || (
          <div class="space-y-5">
            {question_}
            {chosen && flow}
          </div>
        )}
      </dialog>
    </div>
  );
}
