/** @jsxImportSource preact */
import { useEffect, useRef, useState } from "preact/hooks";
import {
  book,
  bookingBody,
  booksHere,
  fetchAvailability,
  freeOption,
  groupByDay,
  policyText,
  type Availability,
  type Choice,
} from "../lib/booking";

// The guided booking flow (VN-7): one question, then either the chosen type's
// open times and a short form, booked through the API, or a link to the
// choice's own booking page when it has no booking type here yet. The
// Turnstile widget is rendered explicitly, since it appears only once a time
// is chosen.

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

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

const CARD =
  "rounded-xl border border-white/10 bg-white/[0.02] px-5 py-4 text-left text-sm font-medium transition-colors hover:border-white/20 hover:bg-white/[0.04] hover:text-accent";
const TIME =
  "rounded-full border border-white/15 bg-white/[0.03] px-3 py-1.5 font-mono text-xs text-slate-200 transition-colors hover:border-accent hover:text-accent";
const INPUT =
  "w-full rounded-xl border border-white/10 bg-white/[0.04] px-4 py-2.5 text-sm text-slate-100 placeholder-slate-500 focus:border-white/25 focus:outline-none";

function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  return new Promise((resolve, reject) => {
    let script = document.querySelector<HTMLScriptElement>(`script[src="${TURNSTILE_SRC}"]`);
    if (!script) {
      script = document.createElement("script");
      script.src = TURNSTILE_SRC;
      script.async = true;
      document.head.appendChild(script);
    }
    script.addEventListener("load", () =>
      window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile did not load")),
    );
    script.addEventListener("error", () => reject(new Error("Turnstile did not load")));
  });
}

export default function BookingFlow({ apiBase, turnstileSiteKey, question, choices }: Props) {
  const [typeId, setTypeId] = useState<string | null>(null);
  const [availability, setAvailability] = useState<Availability | null>(null);
  const [loadError, setLoadError] = useState("");
  const [startsAt, setStartsAt] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [booked, setBooked] = useState<string | null>(null);
  const widgetEl = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);

  async function load(id: string) {
    setLoadError("");
    setAvailability(null);
    try {
      setAvailability(await fetchAvailability(apiBase, id));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }

  useEffect(() => {
    if (typeId) void load(typeId);
  }, [typeId]);

  useEffect(() => {
    if (!startsAt || !widgetEl.current) return;
    let cancelled = false;
    loadTurnstile()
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
      // The form leaves with the time it was for: so does its challenge.
      cancelled = true;
      if (widgetId.current && window.turnstile) window.turnstile.remove(widgetId.current);
      widgetId.current = null;
      setToken("");
    };
  }, [startsAt]);

  function resetChallenge() {
    setToken("");
    if (widgetId.current && window.turnstile) window.turnstile.reset(widgetId.current);
  }

  async function submit(e: Event) {
    e.preventDefault();
    if (!availability || !startsAt || !typeId) return;
    const optionId = freeOption(availability.type);
    if (optionId === null) {
      setError("This lesson can't be booked here yet. Use the contact page.");
      return;
    }
    if (!name.trim() || !email.trim()) {
      setError("Fill in your name and email.");
      return;
    }
    if (!token) {
      setError("Complete the spam check first.");
      return;
    }
    setBusy(true);
    setError("");
    const result = await book(
      apiBase,
      typeId,
      bookingBody({ startsAt, name, email, turnstileToken: token, optionId }),
    );
    setBusy(false);
    if (result.ok) {
      setBooked(result.startsAt);
      return;
    }
    setError(result.message);
    resetChallenge();
    if (result.status === 409) {
      setStartsAt(null);
      void load(typeId);
    }
  }

  if (booked && availability) {
    const day = groupByDay([{ starts_at: booked, ends_at: booked }], availability.type.time_zone)[0];
    return (
      <div class="rounded-xl border border-accent/40 bg-accent/5 px-5 py-4 text-sm" role="status">
        <p class="font-medium text-slate-100">
          Booked: {availability.type.title}, {day?.label} at {day?.slots[0]?.label}.
        </p>
        <p class="mt-1 text-slate-400">A confirmation is on its way to {email.trim()}.</p>
      </div>
    );
  }

  if (!typeId) {
    return (
      <div class="space-y-3">
        <p class="text-sm text-slate-300">{question}</p>
        <div class="grid gap-3 sm:grid-cols-2">
          {choices.map((choice) =>
            booksHere(choice) ? (
              <button type="button" class={CARD} onClick={() => setTypeId(choice.typeId)}>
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
  }

  const days = availability ? groupByDay(availability.slots, availability.type.time_zone) : [];
  const policy = availability ? policyText(availability.type) : null;

  return (
    <div class="space-y-5">
      <button
        type="button"
        class="font-mono text-xs text-slate-500 hover:text-accent"
        onClick={() => {
          setTypeId(null);
          setStartsAt(null);
          setError("");
        }}
      >
        ← Back
      </button>

      {loadError && <p class="text-sm text-red-400">{loadError}</p>}
      {!availability && !loadError && <p class="text-sm text-slate-400">Loading open times…</p>}

      {availability && (
        <div class="space-y-4">
          <div>
            <p class="text-sm font-medium text-slate-100">{availability.type.title}</p>
            <p class="text-xs text-slate-400">
              {availability.type.duration_minutes} minutes with {availability.type.person} · times in{" "}
              {availability.type.time_zone}
            </p>
          </div>

          {days.length === 0 && (
            <p class="text-sm text-slate-400">No open times right now. Check back soon, or use the contact page.</p>
          )}

          {!startsAt &&
            days.map((day) => (
              <div class="space-y-2">
                <p class="font-mono text-xs uppercase tracking-widest text-slate-500">{day.label}</p>
                <div class="flex flex-wrap gap-2">
                  {day.slots.map((slot) => (
                    <button type="button" class={TIME} onClick={() => setStartsAt(slot.starts_at)}>
                      {slot.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}

          {startsAt && (
            <form class="space-y-3" onSubmit={submit}>
              <p class="text-sm text-slate-300">
                {(() => {
                  const chosen = groupByDay([{ starts_at: startsAt, ends_at: startsAt }], availability.type.time_zone)[0];
                  return `${chosen?.label} at ${chosen?.slots[0]?.label}`;
                })()}{" "}
                <button type="button" class="ml-2 font-mono text-xs text-slate-500 hover:text-accent" onClick={() => setStartsAt(null)}>
                  change
                </button>
              </p>
              <input class={INPUT} placeholder="Your name" value={name} onInput={(e) => setName((e.target as HTMLInputElement).value)} required />
              <input class={INPUT} type="email" placeholder="Your email" value={email} onInput={(e) => setEmail((e.target as HTMLInputElement).value)} required />
              <p class="text-xs text-slate-500">Payment is in cash at the start of the lesson.</p>
              {policy && <p class="text-xs text-slate-500">{policy}</p>}
              <div ref={widgetEl}></div>
              <button
                type="submit"
                disabled={busy}
                class="inline-flex items-center gap-2 rounded-full bg-accent px-6 py-2.5 font-mono text-sm font-semibold text-black transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? "Booking…" : "Book →"}
              </button>
            </form>
          )}
          {error && <p class="text-sm text-red-400" role="alert">{error}</p>}
        </div>
      )}
    </div>
  );
}
