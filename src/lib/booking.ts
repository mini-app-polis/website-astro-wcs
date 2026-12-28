// The guided booking flow: which kind of lesson a visitor wants, the open
// times of the booking type (or types, one per length) it leads to, and
// booking one through the API
// (GET /v1/booking/types/{id}/availability, POST .../bookings). YouCanBookMe
// is the engine underneath; the visitor never leaves the site for a choice
// that has a booking type. A choice without one still links out to its own
// booking page.
//
// Nothing here is specific to this site: the choices are passed in, so
// another site can offer its own.

/** One length a place offers, booked as its own booking type. */
export interface Length {
  label: string;
  typeId: string;
}

/** One answer to "what kind of lesson?": booked here (as one booking type,
 * or as one of several lengths, chosen after the time), or linked out. */
export type Choice =
  | { label: string; detail?: string; typeId: string }
  | { label: string; detail?: string; lengths: Length[] }
  | { label: string; detail?: string; href: string };

type BookedHere = Exclude<Choice, { href: string }>;

/** A price a visitor can choose (amount in cents). */
export interface PriceOption {
  id: string;
  label: string;
  amount: number;
  currency: string;
}

/** What the availability route says of a booking type. */
export interface BookingType {
  id: string;
  title: string;
  person: string;
  duration_minutes: number;
  time_zone: string;
  refund_notice_hours?: number;
  late_refund_percent?: number;
  prices?: PriceOption[];
  /** Booking it needs the booker's address (they say where the lesson is). */
  asks_address?: boolean;
}

export interface Slot {
  starts_at: string;
  ends_at: string;
}

export interface Availability {
  type: BookingType;
  slots: Slot[];
}

/** One day's open times, in the time zone they are shown in. */
export interface Day {
  key: string;
  label: string;
  slots: { starts_at: string; label: string }[];
}

/** Whether a choice is booked on the site rather than linked out. */
export function booksHere(choice: Choice): choice is BookedHere {
  return "typeId" in choice || "lengths" in choice;
}

/** The booking types a choice books: its lengths, or its one type. */
export function choiceLengths(choice: BookedHere): Length[] {
  return "lengths" in choice ? choice.lengths : [{ label: "", typeId: choice.typeId }];
}

/** What a link to a place is called (`?lesson=`): its booking type, its first when it has a length each. */
export function choiceKey(choice: Choice): string | null {
  return booksHere(choice) ? (choiceLengths(choice)[0]?.typeId ?? null) : null;
}

/** Several lengths' open times as one: every start any of them has, in
 * order, and for each start the types open then, in the lengths' order. */
export function mergeAvailability(list: Availability[]): { slots: Slot[]; openAt: Map<string, string[]> } {
  const openAt = new Map<string, string[]>();
  const slots: Slot[] = [];
  for (const availability of list) {
    for (const slot of availability.slots) {
      const types = openAt.get(slot.starts_at);
      if (types) {
        if (!types.includes(availability.type.id)) types.push(availability.type.id);
      } else {
        openAt.set(slot.starts_at, [availability.type.id]);
        slots.push(slot);
      }
    }
  }
  slots.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  return { slots, openAt };
}

/** The open times grouped by day, in ``timeZone`` (the visitor's choice), in order. */
export function groupByDay(slots: Slot[], timeZone: string, locale = "en-US"): Day[] {
  const dayKey = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const dayLabel = new Intl.DateTimeFormat(locale, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });
  const timeLabel = new Intl.DateTimeFormat(locale, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
  const days = new Map<string, Day>();
  const ordered = [...slots].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  for (const slot of ordered) {
    const at = new Date(slot.starts_at);
    const key = dayKey.format(at);
    let day = days.get(key);
    if (!day) {
      day = { key, label: dayLabel.format(at), slots: [] };
      days.set(key, day);
    }
    day.slots.push({ starts_at: slot.starts_at, label: timeLabel.format(at) });
  }
  return [...days.values()];
}

/** One open time as the visitor reads it: "Fri, Dec 18 at 9:00 AM". */
export function whenText(startsAt: string, timeZone: string, locale = "en-US"): string {
  const day = groupByDay([{ starts_at: startsAt, ends_at: startsAt }], timeZone, locale)[0];
  return `${day?.label} at ${day?.slots[0]?.label}`;
}

/** The visitor's own time zone, or ``fallback`` when the browser does not say. */
export function visitorTimeZone(fallback: string): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback;
  } catch {
    return fallback;
  }
}

/** The time zones a visitor can pick from, in order, always including ``wanted``. */
export function timeZoneChoices(...wanted: string[]): string[] {
  let all: string[] = [];
  try {
    all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  } catch {
    all = [];
  }
  return [...new Set([...all, ...wanted])].sort();
}

/** A time zone as the visitor reads it: "America/New York". */
export function timeZoneLabel(timeZone: string): string {
  return timeZone.replaceAll("_", " ");
}

/** The month ("2027-01") a day key ("2027-01-08") falls in. */
export function monthOf(dayKey: string): string {
  return dayKey.slice(0, 7);
}

/** The month ``by`` months on from ``month`` (back, when negative). */
export function shiftMonth(month: string, by: number): string {
  const [year, m] = month.split("-").map(Number);
  const at = new Date(Date.UTC(year, m - 1 + by, 1));
  return `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** A month as the visitor reads it: "January 2027". */
export function monthLabel(month: string, locale = "en-US"): string {
  const [year, m] = month.split("-").map(Number);
  return new Intl.DateTimeFormat(locale, { timeZone: "UTC", month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, m - 1, 1)),
  );
}

/** A month's calendar: weeks of seven days, Sunday first. A day is its key
 * ("2027-01-08"), or null before the first and after the last of the month. */
export function monthWeeks(month: string): (string | null)[][] {
  const [year, m] = month.split("-").map(Number);
  const lead = new Date(Date.UTC(year, m - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const cells: (string | null)[] = Array(lead).fill(null);
  for (let d = 1; d <= length; d++) cells.push(`${month}-${String(d).padStart(2, "0")}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** The option chosen first: the type's first, or none when it has no
 * options (it books free). */
export function defaultOption(type: BookingType): PriceOption | undefined {
  return (type.prices ?? [])[0];
}

/** An amount in the currency's smallest unit, as the visitor reads it. */
export function formatAmount(amount: number, currency: string, locale = "en-US"): string {
  if (amount === 0) return "Free";
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currency.toUpperCase(),
    minimumFractionDigits: amount % 100 === 0 ? 0 : 2,
  }).format(amount / 100);
}

/** The booking request's body. */
export function bookingBody(input: {
  startsAt: string;
  name: string;
  email: string;
  turnstileToken: string;
  optionId?: string;
  paymentIntentId?: string;
  address?: string;
}): Record<string, string> {
  const body: Record<string, string> = {
    starts_at: input.startsAt,
    name: input.name.trim(),
    email: input.email.trim(),
    turnstile_token: input.turnstileToken,
  };
  if (input.optionId) body.option_id = input.optionId;
  if (input.paymentIntentId) body.payment_intent_id = input.paymentIntentId;
  if (input.address?.trim()) body.address = input.address.trim();
  return body;
}

/** What the visitor is told when a booking is refused, by the API's error code. */
export function bookingError(status: number, code?: string): string {
  if (status === 409 || code === "slot_taken") {
    return "That time was just taken. Pick another one below.";
  }
  if (code === "challenge_failed") return "The spam check did not pass. Try again.";
  if (code === "address_required") return "Say where the lesson is.";
  if (status === 402 || code === "payment_not_authorized") {
    return "The card was not approved for this booking. Check it and try again.";
  }
  if (status === 422) return "Check your name, email and the time chosen, then try again.";
  return "The booking could not be made just now. Try again in a moment, or use the contact page.";
}

/** The cancellation policy in a sentence, or null when the type states none. */
export function policyText(type: BookingType): string | null {
  const hours = type.refund_notice_hours;
  if (hours === undefined) return null;
  const late = type.late_refund_percent ?? 0;
  const lateText = late === 0 ? "no refund" : `a ${late}% refund`;
  return `Cancel at least ${hours} hours ahead for a full refund; with less notice, ${lateText}.`;
}

function apiError(body: unknown): string | undefined {
  if (body && typeof body === "object" && "error" in body) {
    const error = (body as { error?: { code?: unknown } }).error;
    if (error && typeof error.code === "string") return error.code;
  }
  return undefined;
}

/** A type's open times. Throws with a visitor-facing message on failure. */
export async function fetchAvailability(
  apiBase: string,
  typeId: string,
  fetcher: typeof fetch = fetch,
): Promise<Availability> {
  const base = apiBase.replace(/\/$/, "");
  const res = await fetcher(`${base}/v1/booking/types/${encodeURIComponent(typeId)}/availability`, {
    headers: { accept: "application/json" },
  });
  if (!res.ok) throw new Error("Open times could not be loaded just now. Try again in a moment.");
  return (await res.json()).data as Availability;
}

export type BookResult =
  | { ok: true; bookingId: string; startsAt: string; endsAt: string }
  | { ok: false; status: number; message: string };

/** Book one open time. Never throws for a refusal: it says why instead. */
export async function book(
  apiBase: string,
  typeId: string,
  body: Record<string, string>,
  fetcher: typeof fetch = fetch,
): Promise<BookResult> {
  const base = apiBase.replace(/\/$/, "");
  let res: Response;
  try {
    res = await fetcher(`${base}/v1/booking/types/${encodeURIComponent(typeId)}/bookings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify(body),
    });
  } catch {
    return { ok: false, status: 0, message: bookingError(0) };
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) return { ok: false, status: res.status, message: bookingError(res.status, apiError(json)) };
  const data = json.data;
  return { ok: true, bookingId: data.booking_id, startsAt: data.starts_at, endsAt: data.ends_at };
}

export type PaymentResult =
  | {
      ok: true;
      paymentIntentId: string;
      clientSecret: string;
      publishableKey: string;
      amount: number;
      currency: string;
    }
  | { ok: false; message: string };

/** Open a card payment for a paid option: the card is held, not charged,
 * until the booking is made. Never throws: it says why instead. */
export async function startPayment(
  apiBase: string,
  typeId: string,
  optionId: string,
  startsAt: string,
  fetcher: typeof fetch = fetch,
): Promise<PaymentResult> {
  const base = apiBase.replace(/\/$/, "");
  const failed = { ok: false as const, message: "Card payment could not be started just now. Try again in a moment." };
  let res: Response;
  try {
    res = await fetcher(`${base}/v1/booking/types/${encodeURIComponent(typeId)}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({ option_id: optionId, starts_at: startsAt }),
    });
  } catch {
    return failed;
  }
  if (!res.ok) return failed;
  const data = (await res.json()).data;
  return {
    ok: true,
    paymentIntentId: data.payment_intent_id,
    clientSecret: data.client_secret,
    publishableKey: data.publishable_key,
    amount: data.amount,
    currency: data.currency,
  };
}
