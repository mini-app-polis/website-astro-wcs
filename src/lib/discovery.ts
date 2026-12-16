// Music discovery's pages (VN-3): what the owner's lists show, and what the
// Log song page sends. Kept apart from the components so it can be tested
// without a browser.

/** Which list: songs to get, near matches to settle, songs already had. */
export type ListName = "to-buy" | "think" | "rediscovered";

export const LISTS: { name: ListName; label: string; empty: string }[] = [
  { name: "to-buy", label: "To buy", empty: "Nothing to buy: every song heard is had or skipped." },
  { name: "think", label: "Think I have", empty: "No near matches to settle." },
  { name: "rediscovered", label: "Rediscovered", empty: "No songs heard that the catalog holds yet." },
];

export type Candidate = {
  kind: "version" | "artist_credit" | "unidentified_file";
  title: string;
  artist: string;
};

export type Song = {
  id: string;
  title: string;
  artist: string;
  state: "have" | "think" | "dont";
  candidate: Candidate | null;
  confirmed: boolean | null;
  skipped: boolean;
  skip_note: string | null;
  sighting_count: number;
  first_sighted_at: string;
  last_sighted_at: string;
};

export type ListItem = {
  song: Song;
  sources: { source: string; count: number }[];
  rank: number;
  reasons: string[];
};

/** "heard 3 times · shazam 2, text 1" */
export function sightingsText(item: ListItem): string {
  const n = item.song.sighting_count;
  const heard = `heard ${n} ${n === 1 ? "time" : "times"}`;
  if (item.sources.length === 0) return heard;
  return `${heard} · ${item.sources.map((s) => `${s.source} ${s.count}`).join(", ")}`;
}

/** What a think-I-have is about, as a question. */
export function candidateQuestion(c: Candidate): string {
  const what = `${c.title} — ${c.artist}`;
  if (c.kind === "version") return `You have another version: ${what}. Is it this one?`;
  if (c.kind === "artist_credit") return `You have this title by someone else: ${what}. Is it this one?`;
  return `A library file not yet identified looks like it: ${what}. Is it this one?`;
}

/** "Dec 15, 2026" for a timestamp, in the reader's own time zone. */
export function heardOn(iso: string, locale?: string): string {
  return new Date(iso).toLocaleDateString(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

// --- Log song ---------------------------------------------------------------

/** One entry waiting to be sent: the text, and when it was logged. */
export type Queued = { text: string; at: string };

/** The text a share brings: Android's share target passes a title, text and
 * url separately; any of them may hold the song. Duplicates are dropped. */
export function sharedText(params: URLSearchParams): string {
  const given = ["title", "text", "url"]
    .map((key) => (params.get(key) ?? "").trim())
    .filter(Boolean);
  // A part another part already holds adds nothing: Shazam's title is in
  // its text, and a link is often sent as both text and url.
  const parts = given.filter(
    (value, i) =>
      !given.some((other, j) => j !== i && other.includes(value) && (other !== value || j < i)),
  );
  // A Shazam share's text and link belong on one line, so the API reads them
  // as one song; anything else stays one entry a line.
  if (parts.length > 1 && parts.some((p) => /shazam/i.test(p))) return parts.join(" ");
  return parts.join("\n");
}

/** Where the queue is kept between visits; localStorage in the browser. */
export type QueueStore = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
};

export const QUEUE_KEY = "log-song-queue";

/** The entries still waiting to be sent; malformed or unreadable storage reads as empty. */
export function readQueue(store: QueueStore): Queued[] {
  try {
    const parsed = JSON.parse(store.getItem(QUEUE_KEY) ?? "[]");
    return Array.isArray(parsed)
      ? parsed.filter((q) => q && typeof q.text === "string" && typeof q.at === "string")
      : [];
  } catch {
    return [];
  }
}

/** Save the entries still waiting to be sent, replacing what was stored. */
export function writeQueue(store: QueueStore, queue: Queued[]): void {
  store.setItem(QUEUE_KEY, JSON.stringify(queue));
}

/** The request body for POST /v1/discovery/sightings/text. */
export function textBody(entry: Queued): Record<string, unknown> {
  return { text: entry.text, source: "text", sighted_at: entry.at };
}

/** Send every queued entry, oldest first, stopping at the first that cannot
 * be sent now (offline, or the API down) so nothing is lost. Returns what is
 * left and what each sent entry recorded. */
export async function flushQueue(
  queue: Queued[],
  send: (entry: Queued) => Promise<"sent" | "retry" | "drop">,
): Promise<{ left: Queued[]; sent: number; dropped: number }> {
  let sent = 0;
  let dropped = 0;
  for (let i = 0; i < queue.length; i++) {
    const outcome = await send(queue[i]);
    if (outcome === "retry") return { left: queue.slice(i), sent, dropped };
    if (outcome === "sent") sent++;
    else dropped++;
  }
  return { left: [], sent, dropped };
}
