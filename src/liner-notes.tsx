// LINER NOTES: a paper slip with what is known of the tune. The facts come from the SID file, the stories from the STIL of the HVSC.
// The idea of showing the STIL beside the player comes from DeepSID (Jens-Christian Huus) and chip-player-js (Matt Montag). No code is taken from them.
import React, { useEffect, useRef, useState } from 'react';
import { findNotes, type Note } from './stil';

const STIL_URL = 'https://hvsc.c64.org/download/C64Music/DOCUMENTS/STIL.txt';
const KEEP_MS = 60 * 24 * 3600 * 1000;
let loading: Promise<string> | null = null;

async function fetchStil(): Promise<string> {
  let cache: Cache | null = null, saved: Response | undefined;
  try { cache = await caches.open('hvsc-stil-v1'); saved = await cache.match(STIL_URL); } catch { /* No cache: fetch each time. */ }
  if (saved && Date.now() - Number(saved.headers.get('x-saved')) < KEEP_MS) return saved.text();
  try {
    const response = await fetch(STIL_URL, { signal: AbortSignal.timeout(40000) });
    if (!response.ok) throw Error('HTTP ' + response.status);
    // The list is Latin-1, which Response.text() would read as UTF-8.
    const text = new TextDecoder('iso-8859-1').decode(await response.arrayBuffer());
    if (!text.includes('SID Tune Information List')) throw Error('not the list');
    try { await cache?.put(STIL_URL, new Response(text, { headers: { 'x-saved': String(Date.now()) } })); } catch { /* No room. */ }
    return text;
  } catch (e) {
    if (saved) return saved.text();
    throw e;
  }
}
/** One download per visit at most, and none before the notes are first opened. A failed one is tried again the next time. */
const loadStil = () => loading ??= fetchStil().catch(e => { loading = null; throw e; });

const LABEL: Record<Note['kind'], string> = { NAME: 'Name', AUTHOR: 'By', TITLE: 'Covers', ARTIST: 'Artist', COMMENT: '' };
const Notes = ({ notes }: { notes: Note[] }) => <>{notes.map((n, i) => <p key={i} className={'note-' + n.kind.toLowerCase()}>{LABEL[n.kind] && <span>{LABEL[n.kind]} </span>}{n.text}</p>)}</>;

type Props = { path: string | null; title: string; author: string; facts: [string, string][]; song: number; onClose: () => void };
export function LinerNotes({ path, title, author, facts, song, onClose }: Props) {
  const [stil, setStil] = useState<string | null>(null), [failed, setFailed] = useState(false);
  const wanted = path !== null;
  useEffect(() => {
    if (!wanted) return;
    let gone = false;
    setFailed(false);
    loadStil().then(t => { if (!gone) setStil(t); }, () => { if (!gone) setFailed(true); });
    return () => { gone = true; };
  }, [wanted]);
  const close = useRef(onClose); close.current = onClose;
  const fold = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    fold.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, []);
  const found = React.useMemo(() => path && stil ? findNotes(stil, path) : null, [path, stil]);
  const status = !path ? 'This tune is not from the HVSC catalog, so there are no notes on it.'
    : failed ? 'The notes could not be fetched from the HVSC. Close this slip and open it again to retry.'
    : !found ? 'Fetching the notes from the HVSC…'
    : !found.tune.length && !found.folder.length ? 'The HVSC has no notes on this tune.' : '';
  return <div className="manual-overlay" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className="c64-shell manual-portal notes-portal">
    <div id="liner-notes" className="manual-plate manual-sheet notes-sheet" role="dialog" aria-modal="true" aria-label="Liner notes">
      <div className="manual-head"><strong>LINER NOTES</strong><button ref={fold} type="button" onClick={onClose} aria-label="Close the liner notes">CLOSE ✕</button></div>
      <h2>{title}</h2><p className="notes-author">{author}</p>
      <dl>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
      <div className="notes-body">
        {status && <p role="status">{status}</p>}
        {found?.tune.map((g, i) => <section key={i} aria-current={g.song === song || undefined}>{g.song !== null && <b>SUB-TUNE {g.song}</b>}<Notes notes={g.notes} /></section>)}
        {!!found?.folder.length && <section><b>THE COMPOSER</b><Notes notes={found.folder} /></section>}
      </div>
      <p className="notes-source">Notes: <a href="https://hvsc.c64.org" target="_blank" rel="noopener noreferrer">SID Tune Information List (STIL)</a>, High Voltage SID Collection</p>
    </div></div></div>;
}
