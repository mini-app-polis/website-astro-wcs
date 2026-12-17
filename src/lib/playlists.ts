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

/** The URL of the playlist named ``name`` among ``rows``, or null. */
export function playlistUrl(rows: unknown, name: string | null): string | null {
  if (!name || !Array.isArray(rows)) return null;
  for (const row of rows as PlaylistRow[]) {
    if (row && typeof row.name === "string" && row.name.trim() === name) {
      const url = safeUrl(row.url);
      if (url) return url;
    }
  }
  return null;
}


export interface ListenableSet extends SetLike {
  spotify_playlist_url?: unknown;
  swingstation_url?: unknown;
}

export interface ListenLink {
  label: "Spotify" | "TIDAL" | "SwingStation";
  url: string;
}

/**
 * A set's links to each service that has it, Spotify first: the set's own
 * Spotify playlist URL, else the Spotify playlist of its name; the TIDAL
 * playlist of its name; its SwingStation page. Empty when none has it.
 * The set page and the set list both show these.
 */
export function setListenLinks(
  set: ListenableSet,
  spotifyRows: unknown,
  tidalRows: unknown,
): ListenLink[] {
  const name = setPlaylistName(set);
  const links: [ListenLink["label"], string | null][] = [
    ["Spotify", safeUrl(set.spotify_playlist_url) ?? playlistUrl(spotifyRows, name)],
    ["TIDAL", playlistUrl(tidalRows, name)],
    ["SwingStation", safeUrl(set.swingstation_url)],
  ];
  return links
    .filter((link): link is [ListenLink["label"], string] => link[1] !== null)
    .map(([label, url]) => ({ label, url }));
}

export interface SwingStationTotals {
  plays?: unknown;
  likes?: unknown;
  followers?: unknown;
}

/**
 * One line of the DJ's SwingStation numbers ("1,234 plays · 56 likes ·
 * 7 followers"), or null when there are none to show.
 */
export function swingStationLine(totals: SwingStationTotals | null | undefined): string | null {
  if (!totals) return null;
  const parts: string[] = [];
  for (const [key, singular] of [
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
