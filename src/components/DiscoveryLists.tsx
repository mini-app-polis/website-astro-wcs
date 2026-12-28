/** @jsxImportSource preact */
import { useEffect, useState } from "preact/hooks";
import { getSessionToken } from "../lib/session";
import { readParam, writeParams } from "../lib/url-state";
import {
  LISTS,
  candidateQuestion,
  heardOn,
  sightingsText,
  type ListItem,
  type ListName,
} from "../lib/discovery";

// The owner's music discovery lists (VN-3): songs heard and not had, ranked
// with why; near matches to settle once; and songs heard that the catalog
// already holds. Reading needs discovery.songs.read and settling a song
// discovery.songs.write: the API decides, and a refusal is what a visitor
// without them sees.

type Props = { apiBase: string };

const PAGE = 100;
const BTN =
  "rounded-full border border-white/15 bg-white/[0.03] px-3 py-1 text-xs text-slate-200 transition-colors hover:border-accent hover:text-accent disabled:opacity-50";
const INPUT =
  "w-full rounded-md border border-white/15 bg-white/[0.03] px-3 py-1.5 text-sm text-slate-100 focus:border-accent focus:outline-none";

type State =
  | { kind: "loading" }
  | { kind: "refused"; message: string }
  | { kind: "failed"; message: string }
  | { kind: "ready" };

function Row({
  item,
  list,
  act,
}: {
  item: ListItem;
  list: ListName;
  act: (path: string, body: Record<string, unknown>) => Promise<string | null>;
}) {
  const { song } = item;
  const [skipping, setSkipping] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(path: string, body: Record<string, unknown>) {
    setBusy(true);
    setError("");
    const problem = await act(path, body);
    setBusy(false);
    if (problem) setError(problem);
  }

  return (
    <li class="space-y-2 rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <div class="flex items-baseline justify-between gap-3">
        <p class="text-sm text-slate-100">
          {list === "to-buy" && <span class="mr-2 font-mono text-xs text-slate-500">{item.rank}</span>}
          {song.title} <span class="text-slate-400">— {song.artist}</span>
        </p>
        <span class="shrink-0 text-xs text-slate-500">last heard {heardOn(song.last_sighted_at)}</span>
      </div>
      <p class="text-xs text-slate-400">{sightingsText(item)}</p>
      {list === "to-buy" && item.reasons.length > 0 && (
        <p class="text-xs text-slate-500">Ranked by: {item.reasons.join("; ")}</p>
      )}
      {list === "think" && song.candidate && (
        <div class="flex flex-wrap items-center gap-2">
          <p class="text-sm text-amber-200/80">{candidateQuestion(song.candidate)}</p>
          <button class={BTN} disabled={busy} onClick={() => run(`/v1/discovery/songs/${song.id}/confirm`, { has_it: true })}>
            Yes, I have it
          </button>
          <button class={BTN} disabled={busy} onClick={() => run(`/v1/discovery/songs/${song.id}/confirm`, { has_it: false })}>
            No
          </button>
        </div>
      )}
      {list === "to-buy" && !skipping && (
        <button class={BTN} onClick={() => setSkipping(true)}>
          Skip
        </button>
      )}
      {list === "to-buy" && skipping && (
        <form
          class="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run(`/v1/discovery/songs/${song.id}/skip`, note.trim() ? { note: note.trim() } : {});
          }}
        >
          <input
            class={INPUT}
            placeholder="Why (optional)"
            value={note}
            onInput={(e) => setNote((e.target as HTMLInputElement).value)}
          />
          <button class={BTN} type="submit" disabled={busy}>
            Skip it
          </button>
        </form>
      )}
      {error && <p class="text-sm text-red-300">{error}</p>}
    </li>
  );
}

export default function DiscoveryLists({ apiBase }: Props) {
  const base = apiBase.replace(/\/$/, "");
  // The list in the URL, read after mounting: the buttons are rendered at
  // build, and hydrating does not correct what differs.
  const [list, setList] = useState<ListName | null>(null);
  useEffect(() => {
    setList(LISTS.find((l) => l.name === readParam("list"))?.name ?? "to-buy");
  }, []);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [items, setItems] = useState<ListItem[]>([]);
  const [total, setTotal] = useState(0);

  async function authed(path: string, init: RequestInit = {}): Promise<Response> {
    const token = await getSessionToken();
    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${base}${path}`, { ...init, headers });
  }

  async function load(name: ListName, offset: number) {
    const res = await authed(`/v1/discovery/lists/${name}?limit=${PAGE}&offset=${offset}`);
    if (res.status === 401 || res.status === 403) {
      setState({
        kind: "refused",
        message: `The API refused (${res.status}): this page needs discovery.songs.read.`,
      });
      return;
    }
    if (!res.ok) {
      setState({ kind: "failed", message: `The API answered ${res.status}.` });
      return;
    }
    const body = await res.json();
    setItems((before) => (offset === 0 ? body.data : [...before, ...body.data]));
    setTotal(body.meta?.total ?? body.data.length);
    setState({ kind: "ready" });
  }

  useEffect(() => {
    if (!list) return;
    setState({ kind: "loading" });
    load(list, 0);
  }, [list]);

  async function act(path: string, body: Record<string, unknown>): Promise<string | null> {
    const res = await authed(path, { method: "POST", body: JSON.stringify(body) });
    if (res.status === 401 || res.status === 403) return `The API refused (${res.status}).`;
    if (!res.ok) {
      const err = await res.json().catch(() => null);
      return err?.error?.message ?? `The API answered ${res.status}.`;
    }
    if (list) await load(list, 0);
    return null;
  }

  const current = LISTS.find((l) => l.name === list) ?? LISTS[0];

  return (
    <div class="space-y-6">
      <div class="flex flex-wrap gap-2">
        {LISTS.map((l) => (
          <button
            class={`${BTN} ${l.name === list ? "border-accent text-accent" : ""}`}
            onClick={() => {
              setList(l.name);
              writeParams({ list: l.name });
            }}
          >
            {l.label}
          </button>
        ))}
        <a class={BTN} href="/admin/log-song">
          Log a song
        </a>
      </div>
      {state.kind === "loading" && <p class="text-sm text-slate-500">Loading…</p>}
      {(state.kind === "refused" || state.kind === "failed") && (
        <p class="text-sm text-slate-400">{state.message}</p>
      )}
      {state.kind === "ready" && list && (
        <>
          <p class="text-sm text-slate-400">
            {total === 0 ? current.empty : `${total} ${total === 1 ? "song" : "songs"}.`}
          </p>
          <ul class="space-y-3">
            {items.map((item) => (
              <Row key={item.song.id} item={item} list={list} act={act} />
            ))}
          </ul>
          {items.length < total && (
            <button class={BTN} onClick={() => load(list, items.length)}>
              Show more
            </button>
          )}
        </>
      )}
    </div>
  );
}
