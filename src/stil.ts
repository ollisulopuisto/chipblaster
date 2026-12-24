// The SID Tune Information List (STIL) of the High Voltage SID Collection: which song a tune covers, and what its composer said of it.
// Nothing here needs a browser. The text is fetched in liner-notes.tsx.

export type Note = { kind: 'NAME' | 'AUTHOR' | 'TITLE' | 'ARTIST' | 'COMMENT'; text: string };
/** Notes on one sub-tune, counted from 1, or on the whole file when `song` is null. */
export type NoteGroup = { song: number | null; notes: Note[] };

function parseEntry(body: string): NoteGroup[] {
  const groups: NoteGroup[] = [];
  let group: NoteGroup | null = null, note: Note | null = null;
  for (const line of body.split(/\r?\n/)) {
    const song = /^\(#(\d+)\)\s*$/.exec(line);
    if (song) { groups.push(group = { song: +song[1], notes: [] }); note = null; continue; }
    const field = /^ {0,3}(NAME|AUTHOR|TITLE|ARTIST|COMMENT): ?(.*)$/.exec(line);
    if (field) {
      if (!group) groups.push(group = { song: null, notes: [] });
      group.notes.push(note = { kind: field[1] as Note['kind'], text: field[2].trim() });
    } else if (note && line.trim()) note.text += ' ' + line.trim();
  }
  return groups;
}

function entry(stil: string, name: string): NoteGroup[] {
  const at = new RegExp('^' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\r?\\n', 'm').exec(stil);
  if (!at) return [];
  const from = at.index + at[0].length, end = stil.slice(from).search(/\r?\n[ \t]*\r?\n/); // JavaScript's ^ and $ also match between \r and \n, so they cannot find an empty line here.
  return parseEntry(end < 0 ? stil.slice(from) : stil.slice(from, from + end));
}

/** What the list says of a tune, and of the folders it lies in (a folder is most often a composer). `path` is as in the catalog. */
export function findNotes(stil: string, path: string): { tune: NoteGroup[]; folder: Note[] } {
  const folder: Note[] = [];
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1))
    for (const g of entry(stil, '/' + path.slice(0, i + 1))) folder.push(...g.notes);
  return { tune: entry(stil, '/' + path), folder };
}

/** The clock and the chip a tune was written for, from the flags in its header. Empty when the header does not say. */
export function writtenFor(header: Uint8Array): string {
  if (header.length < 0x78 || header[5] < 2) return '';
  const clock = ['', 'PAL', 'NTSC', 'PAL or NTSC'][(header[0x77] >> 2) & 3];
  const chip = ['', '6581', '8580', '6581 or 8580'][(header[0x77] >> 4) & 3];
  return [clock, chip].filter(Boolean).join(', ');
}

/** The first SID file among dropped files, or null. */
export const pickSid = <T extends { name: string }>(files: T[]): T | null => files.find(f => /\.sid$/i.test(f.name)) ?? null;
