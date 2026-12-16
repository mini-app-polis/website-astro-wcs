/** @jsxImportSource preact */
import { useEffect, useState } from "preact/hooks";
import { getSessionToken } from "../lib/session";
import {
  flushQueue,
  readQueue,
  sharedText,
  textBody,
  writeQueue,
  type Queued,
} from "../lib/discovery";

// The owner's Log song page (VN-3-07). A song arrives three ways: shared
// from another app (Shazam's Share menu on Android lands here through the
// web-app manifest's share_target, as ?title=&text=&url=), typed, or pasted
// (one song a line, Spotify links, Shazam shares). Every entry goes into a
// queue kept in this browser first, then is sent to
// POST /v1/discovery/sightings/text. Offline or signed out, it waits in the
// queue and is sent the next time the page is open and online, so a song
// shared in a dark venue is not lost.

type Props = { apiBase: string };

type Recorded = { title: string; artist: string; state: string };
type Unread = { line: string; reason: string };

const BTN =
  "rounded-full border border-white/15 bg-white/[0.03] px-4 py-1.5 text-sm text-slate-200 transition-colors hover:border-accent hover:text-accent disabled:opacity-50";

const STATE_LABEL: Record<string, string> = {
  have: "you have it",
  think: "you might have it",
  dont: "to buy",
};

export default function LogSong({ apiBase }: Props) {
  const base = apiBase.replace(/\/$/, "");
  const [text, setText] = useState("");
  const [queued, setQueued] = useState<Queued[]>([]);
  const [recorded, setRecorded] = useState<Recorded[]>([]);
  const [unread, setUnread] = useState<Unread[]>([]);
  const [status, setStatus] = useState("");

  async function send(entry: Queued): Promise<"sent" | "retry" | "drop"> {
    if (!navigator.onLine) return "retry";
    const token = await getSessionToken();
    if (!token) return "retry";
    let res: Response;
    try {
      res = await fetch(`${base}/v1/discovery/sightings/text`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(textBody(entry)),
      });
    } catch {
      return "retry";
    }
    if (res.status === 401 || res.status === 403 || res.status >= 500) return "retry";
    if (!res.ok) return "drop";
    const data = (await res.json()).data;
    setRecorded((before) => [...data.recorded, ...before]);
    setUnread((before) => [...data.unread, ...before]);
    return "sent";
  }

  async function flush() {
    const queue = readQueue(localStorage);
    if (queue.length === 0) return;
    setStatus("Sending…");
    const { left, sent, dropped } = await flushQueue(queue, send);
    writeQueue(localStorage, left);
    setQueued(left);
    const waiting = left.length ? `${left.length} waiting to send (offline or signed out).` : "";
    const lost = dropped ? `${dropped} refused by the API.` : "";
    setStatus([sent ? `${sent} sent.` : "", waiting, lost].filter(Boolean).join(" "));
  }

  function add(entry: string) {
    const trimmed = entry.trim();
    if (!trimmed) return;
    const queue = [...readQueue(localStorage), { text: trimmed, at: new Date().toISOString() }];
    writeQueue(localStorage, queue);
    setQueued(queue);
  }

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const shared = sharedText(params);
    if (shared) {
      add(shared);
      history.replaceState(null, "", location.pathname);
    }
    setQueued(readQueue(localStorage));
    flush();
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/log-song-sw.js", { scope: "/admin/log-song/" }).catch(() => {});
    }
    window.addEventListener("online", flush);
    return () => window.removeEventListener("online", flush);
  }, []);

  return (
    <div class="space-y-6">
      <form
        class="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          add(text);
          setText("");
          flush();
        }}
      >
        <textarea
          class="h-32 w-full rounded-md border border-white/15 bg-white/[0.03] px-3 py-2 text-sm text-slate-100 focus:border-accent focus:outline-none"
          placeholder={"Golden Hour - JVKE\nhttps://open.spotify.com/track/…\nI used Shazam to discover …"}
          value={text}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
        />
        <div class="flex flex-wrap items-center gap-3">
          <button class={BTN} type="submit" disabled={!text.trim()}>
            Log
          </button>
          <a class={BTN} href="/admin/discovery">
            The lists
          </a>
          {status && <span class="text-sm text-slate-400">{status}</span>}
        </div>
      </form>
      {queued.length > 0 && (
        <div class="space-y-1">
          <p class="text-sm text-amber-200/80">Waiting to send:</p>
          <ul class="space-y-1 font-mono text-xs text-slate-400">
            {queued.map((q) => (
              <li>{q.text}</li>
            ))}
          </ul>
        </div>
      )}
      {recorded.length > 0 && (
        <ul class="space-y-1 text-sm">
          {recorded.map((r) => (
            <li class="text-emerald-300">
              {r.title} — {r.artist} <span class="text-slate-400">({STATE_LABEL[r.state] ?? r.state})</span>
            </li>
          ))}
        </ul>
      )}
      {unread.length > 0 && (
        <ul class="space-y-1 text-sm">
          {unread.map((u) => (
            <li class="text-red-300">
              {u.line} <span class="text-slate-400">— {u.reason}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
