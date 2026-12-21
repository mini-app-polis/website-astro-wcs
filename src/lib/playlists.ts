import { safeUrl } from "./url.ts";

/**
 * A set's playlists on each service. music-history-cog names every set's
 * playlist after the set ("YYYY-MM-DD Venue", the set's source_file), on
 * Spotify and on TIDAL alike, and the API lists each service's playlists
 * (/v1/spotify/playlists, /v1/tidal/playlists). A set has a link on a
 * service only when that service has a playlist of its name with a usable
 * URL.
 */

export interface PlaylistRow {
  name?: unknown;
  url?: unknown;
  tracks_total?: unknown;
}

export interface SetLike {
  source_file?: string | null;
  set_date?: string | null;
  venue?: string | null;
}

/** The name a set's playlists go by: its source_file, else "date venue". */
export function setPlaylistName(set: SetLike): string | null {
  const fromFile = (set.source_file ?? "").trim().replace(/\.csv$/i, "");
  if (fromFile) return fromFile;
  const date = (set.set_date ?? "").slice(0, 10);
  const venue = (set.venue ?? "").trim();
  return date && venue ? `${date} ${venue}` : null;
}

/**
 * What tells a set apart from its venue's others that day: the text after a
 * spaced dash in its name ("2027-01-15 MADjam - Novice Finals"), which
 * music-history-cog leaves out of the venue. Null when there is none.
 */
export function setDetail(set: SetLike): string | null {
  const match = /^\d{4}-\d{2}-\d{2}(?:-\d{2})?\s+\S.*?\s+[-–—]\s+(\S.*)$/.exec(
    setPlaylistName(set) ?? "",
  );
  const detail = match?.[1] ?? null;
  // A venue that itself holds the dash already shows it.
  return detail && !(set.venue ?? "").includes(detail) ? detail : null;
}

/** The playlist named ``name`` among ``rows`` with a usable URL, or null. */
function playlistRow(rows: unknown, name: string | null): { url: string; tracks: number | null } | null {
  if (!name || !Array.isArray(rows)) return null;
  for (const row of rows as PlaylistRow[]) {
    if (row && typeof row.name === "string" && row.name.trim() === name) {
      const url = safeUrl(row.url);
      if (url) return { url, tracks: trackCount(row.tracks_total) };
    }
  }
  return null;
}

/** A playlist's track count, or null when the row has none. */
function trackCount(value: unknown): number | null {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : null;
}

/** The URL of the playlist named ``name`` among ``rows``, or null. */
export function playlistUrl(rows: unknown, name: string | null): string | null {
  return playlistRow(rows, name)?.url ?? null;
}

/**
 * One line of a service's playlists for the Listen page ("112 playlists ·
 * radio 200 tracks"): every playlist but the one named Radio, and how many
 * tracks Radio holds. Null when the API gave no playlists.
 */
export function serviceLine(rows: unknown): string | null {
  if (!Array.isArray(rows) || rows.length === 0) return null;
  const valid = (rows as PlaylistRow[]).filter((r) => r && typeof r.name === "string");
  const sets = valid.filter((r) => (r.name as string).trim() !== "Radio").length;
  const parts = [`${sets.toLocaleString("en-US")} ${sets === 1 ? "playlist" : "playlists"}`];
  const radio = valid.find((r) => (r.name as string).trim() === "Radio");
  const radioTracks = radio ? trackCount(radio.tracks_total) : null;
  if (radioTracks !== null) {
    parts.push(`radio ${radioTracks.toLocaleString("en-US")} ${radioTracks === 1 ? "track" : "tracks"}`);
  }
  return parts.join(" · ");
}


export interface ListenableSet extends SetLike {
  spotify_playlist_url?: unknown;
  swingstation_url?: unknown;
}

export interface ListenLink {
  label: "Spotify" | "TIDAL" | "SwingStation";
  url: string;
  /** Tracks on the service's playlist for the set, or null when unknown. */
  tracks: number | null;
}

/**
 * A set's links to each service that has it, in this order: the TIDAL
 * playlist of its name; its SwingStation page; the set's own Spotify
 * playlist URL, else the Spotify playlist of its name. Empty when none has it.
 * The set page and the set list both show these.
 *
 * Each link carries its playlist's track count. SwingStation plays the
 * set's Spotify playlist, so it shares Spotify's count.
 */
export function setListenLinks(
  set: ListenableSet,
  spotifyRows: unknown,
  tidalRows: unknown,
): ListenLink[] {
  const name = setPlaylistName(set);
  const spotify = playlistRow(spotifyRows, name);
  const tidal = playlistRow(tidalRows, name);
  const spotifyTracks = spotify?.tracks ?? null;
  const links: [ListenLink["label"], string | null, number | null][] = [
    ["TIDAL", tidal?.url ?? null, tidal?.tracks ?? null],
    ["SwingStation", safeUrl(set.swingstation_url), spotifyTracks],
    ["Spotify", safeUrl(set.spotify_playlist_url) ?? spotify?.url ?? null, spotifyTracks],
  ];
  return links
    .filter((link): link is [ListenLink["label"], string, number | null] => link[1] !== null)
    .map(([label, url, tracks]) => ({ label, url, tracks }));
}

export interface SwingStationTotals {
  sets?: unknown;
  plays?: unknown;
  likes?: unknown;
  followers?: unknown;
}

/** A listen link's contents: the service, its track count dimmed, then ↗. */
export function listenLinkNodes(link: ListenLink, doc: Document): (Node | string)[] {
  const nodes: (Node | string)[] = [link.label];
  if (link.tracks !== null) {
    const count = doc.createElement("span");
    count.className = "font-normal text-slate-500";
    count.textContent = ` ${link.tracks}`;
    nodes.push(count);
  }
  nodes.push(" ↗");
  return nodes;
}

/**
 * One line of the DJ's SwingStation numbers ("10 sets · 1,234 plays ·
 * 56 likes · 7 followers"), or null when there are none to show.
 */
export function swingStationLine(totals: SwingStationTotals | null | undefined): string | null {
  if (!totals) return null;
  const parts: string[] = [];
  for (const [key, singular] of [
    ["sets", "set"],
    ["plays", "play"],
    ["likes", "like"],
    ["followers", "follower"],
  ] as const) {
    const n = totals[key];
    if (typeof n === "number" && Number.isFinite(n) && n > 0) {
      parts.push(`${n.toLocaleString("en-US")} ${n === 1 ? singular : key}`);
    }
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}
