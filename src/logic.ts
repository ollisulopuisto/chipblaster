// The decisions behind the panel that need no browser: what a list shows, which track is next, what the display says.
// App.tsx and panels.tsx call these, and so do the tests in test/. Do not copy them into a test.

const NON_ASCII = /[\u0080-\uFFFF]/;
/** Pixel and segment fonts have plain letters only. */
export const foldAccents = (t: string) => !NON_ASCII.test(t) ? t : t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/Æ/g, 'AE').replace(/ø/g, 'o').replace(/Ø/g, 'O');

/** The form in which paths and search words are compared. */
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[_-]/g, ' ');

type Browse = { query: string; folder: string; category: string; favorites: Set<string> | null };
/** Tunes under the open folder, or, with a query, those of the category (or of the favorites) that contain every word.
 *  `normalized` holds the paths in compared form, in the same order; it saves normalizing 61,000 paths on each keystroke. */
export function filterTunes(paths: string[], normalized: string[], { query, folder, category, favorites }: Browse): string[] {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean);
  if (words.length) {
    const prefix = category + '/', matched: string[] = [];
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i];
      if (!(favorites ? favorites.has(p) : p.startsWith(prefix))) continue;
      const norm = normalized[i] || normalize(p);
      if (words.every(w => norm.includes(w))) matched.push(p);
    }
    return matched;
  }
  if (favorites) return paths.filter(p => favorites.has(p));
  const prefix = folder || category + '/';
  return paths.filter(p => p.startsWith(prefix));
}

/** Splits the paths under `base` into its direct subfolders and the tunes that lie in it. */
export function splitFolder(paths: string[], base: string): { folders: string[]; visibleTunes: string[] } {
  const folders = new Set<string>(), visibleTunes: string[] = [];
  for (const p of paths) {
    const slash = p.indexOf('/', base.length);
    if (slash !== -1) folders.add(p.slice(base.length, slash)); else visibleTunes.push(p);
  }
  return { folders: Array.from(folders), visibleTunes };
}

export const PAGE_SIZE = 20;
/** One page of a list. A selection that is not on the page falls back to its first tune. */
export function browsePage(visibleTunes: string[], page: number, selected: string | null) {
  const pageCount = Math.max(1, Math.ceil(visibleTunes.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount - 1);
  const tunes = visibleTunes.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE);
  const selectedTune = selected && tunes.includes(selected) ? selected : (tunes[0] ?? null);
  return { pageCount, currentPage, tunes, selectedTune };
}

type Track = { id: string };
/** The selected playlist row: the one picked, else the one playing, else the first. */
export function selectQueueTrack<T extends Track>(rows: T[], selectedId: string | null, activeId: string | null): [T | null, number] {
  let i = -1;
  if (selectedId) i = rows.findIndex(t => t.id === selectedId);
  if (i < 0 && activeId) i = rows.findIndex(t => t.id === activeId);
  if (i < 0 && rows.length) i = 0;
  return [i >= 0 ? rows[i] : null, i];
}

/** The playlist in its three groups. `i` is the row's place in the whole list. */
export function partitionQueue<T extends Track>(rows: T[], activeId: string | null, playedIds: string[]) {
  const done = new Set(playedIds);
  const played: { track: T; i: number }[] = [], current: { track: T; i: number }[] = [], upcoming: { track: T; i: number }[] = [];
  rows.forEach((track, i) => (track.id === activeId ? current : done.has(track.id) ? played : upcoming).push({ track, i }));
  return [{ group: 'played' as const, tracks: played }, { group: 'current' as const, tracks: current }, { group: 'upcoming' as const, tracks: upcoming }];
}

/** The name that a tune's path gives it. */
export const tuneName = (path: string) => path.split('/').pop()!.replace(/\.sid$/i, '').replace(/_/g, ' ') || path;

/** The 48-bit id of a path in a share link. Links are out in the world, so the result must never change. */
export const tuneId = (path: string) => {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (((h2 >>> 0) % 65536) * 4294967296 + (h1 >>> 0)).toString(36);
};

/** Whether the song keys have somewhere to go in the catalog. A tune that is not in it (index -1) has no neighbours. */
export const catalogSkips = (index: number, total: number) => ({ previous: index > 0, next: index >= 0 && index < total - 1 });

/** Length in seconds from a catalog entry such as "3:56", kept between 1 second and 10 minutes. */
export function parseLength(entry: string | undefined): number | null {
  const m = entry?.match(/^(\d+):(\d+)/);
  return m ? Math.min(600, Math.max(1, Number(m[1]) * 60 + Number(m[2]))) : null;
}

/** How many seconds the seek bar spans: the tune's own length, or, when it is not known, whole minutes that stay at least half a minute ahead of the tape. */
export const seekRange = (length: number | null, position: number) => length ?? Math.min(600, Math.max(60, Math.ceil((position + 30) / 60) * 60));

/** What the picture tube scrolls, and the text its patterns grow from. */
export function scrollTexts(s: { sharePath: string | null; loaded: boolean; playing: boolean; title: string; author: string; customMsg: string }) {
  const songLine = (s.sharePath || s.loaded || s.playing) && s.title && !/^Decoding/i.test(s.title) ? s.title + (s.author ? ' / ' + s.author : '') : 'CHIPBLASTER';
  return { songLine, scrollText: songLine + (s.customMsg ? '   ***   ' + s.customMsg : '') + '   ', vizSeed: s.sharePath || s.title + '|' + s.author };
}

/** The seam between the speaker doors must run between two letters, so each line is split at the letter gap nearest its middle.
 *  Widths are rough (narrow, normal, wide); they only have to pick the right gap. */
export function splitLine(text: string): [string, string] {
  const w = Array.from(text, c => /[I1 .]/.test(c) ? .8 : /[MW]/.test(c) ? 1.3 : 1);
  const half = w.reduce((a, b) => a + b, 0) / 2;
  let best = 0, off = Infinity, x = 0;
  for (let i = 1; i < text.length; i++) {
    x += w[i - 1];
    if (text[i] !== ' ' && text[i - 1] !== ' ' && Math.abs(x - half) < off) { off = Math.abs(x - half); best = i; }
  }
  return [text.slice(0, best), text.slice(best)];
}

export type SleepSetting = 'off' | '30' | '60';
/** Loudness while the sleep timer runs: full until the last minute, then down to nothing. Squared, because the ear hears that as an even fall. */
export const sleepGain = (msLeft: number) => Math.min(1, Math.max(0, msLeft / 60_000)) ** 2;
/** Minutes left as the tooltip tells them: 1 stands for the last minute. */
export const sleepMinutes = (msLeft: number) => Math.max(0, Math.ceil(msLeft / 60_000));

/** Whether a Last.fm login that comes back at `now` was begun in this browser, at `asked`, within the hour. */
export const loginExpected = (asked: unknown, now: number) => typeof asked === 'number' && now >= asked && now - asked < 3_600_000;

/** No SID tune comes near this size; the memory of the C64 is 64 KB. */
export const MAX_SID_BYTES = 1024 * 1024;
