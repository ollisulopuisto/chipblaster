// Calls the code the app runs. Expected values are written out by hand, never computed by a copy of the code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { browsePage, catalogSkips, filterTunes, foldAccents, normalize, parseLength, partitionQueue, scrollTexts, seekRange, selectQueueTrack, sleepGain, sleepMinutes, splitFolder, splitLine, tuneId } from '../src/logic.ts';

const COMMANDO = 'MUSICIANS/H/Hubbard_Rob/Commando.sid';
const PATHS = [
  'DEMOS/A-F/Commando_Demo.sid',
  'MUSICIANS/G/Galway_Martin/Arkanoid.sid',
  'MUSICIANS/H/Hubbard_Rob/Commando.sid',
  'MUSICIANS/H/Hubbard_Rob/Sub/Ace_II.sid',
  'MUSICIANS/H/Hülsbeck_Chris/Shades.sid',
];
const NORMALIZED = PATHS.map(normalize);
const find = (o) => filterTunes(PATHS, NORMALIZED, { query: '', folder: '', category: 'MUSICIANS', favorites: null, ...o });

test('accents and special letters become plain letters, and plain text stays as it is', () => {
  for (const [from, to] of [['Jäger', 'Jager'], ['Straße', 'Strasse'], ['Sørensen', 'Sorensen'], ['KØBENHAVN', 'KOBENHAVN'], ['Encyclopædia', 'Encyclopaedia'], ['ÆGIS', 'AEGIS'], ['Ångström', 'Angstrom'], ['PAGE 1/3058', 'PAGE 1/3058']])
    assert.equal(foldAccents(from), to);
});

test('search finds tunes that contain every word, in any order, without regard to case, accents or underscores', () => {
  assert.deepEqual(find({ query: 'commando rob' }), [COMMANDO]);
  assert.deepEqual(find({ query: '  HULSBECK ' }), ['MUSICIANS/H/Hülsbeck_Chris/Shades.sid']);
  assert.deepEqual(find({ query: 'hubbard arkanoid' }), []);
});

test('search stays in the open category but covers all of its folders', () => {
  assert.deepEqual(find({ query: 'commando', category: 'DEMOS' }), ['DEMOS/A-F/Commando_Demo.sid']);
  assert.deepEqual(find({ query: 'commando', folder: 'MUSICIANS/G/' }), [COMMANDO]);
});

test('the star filter shows only saved tunes, from every category, and can be searched', () => {
  const favorites = new Set([COMMANDO, 'DEMOS/A-F/Commando_Demo.sid', 'MUSICIANS/X/Gone.sid']);
  assert.deepEqual(find({ favorites }), ['DEMOS/A-F/Commando_Demo.sid', COMMANDO]);
  assert.deepEqual(find({ favorites, query: 'hubbard' }), [COMMANDO]);
  assert.deepEqual(find({ favorites: new Set() }), []);
});

test('search works before the normalized list is ready', () => {
  assert.deepEqual(filterTunes(PATHS, [], { query: 'hulsbeck', folder: '', category: 'MUSICIANS', favorites: null }), ['MUSICIANS/H/Hülsbeck_Chris/Shades.sid']);
});

test('a folder shows its direct subfolders once each, and only its own tunes', () => {
  assert.deepEqual(splitFolder(find({ folder: 'MUSICIANS/H/' }), 'MUSICIANS/H/'), { folders: ['Hubbard_Rob', 'Hülsbeck_Chris'], visibleTunes: [] });
  assert.deepEqual(splitFolder(find({ folder: 'MUSICIANS/H/Hubbard_Rob/' }), 'MUSICIANS/H/Hubbard_Rob/'), { folders: ['Sub'], visibleTunes: [COMMANDO] });
});

test('a list is shown 20 tunes at a time', () => {
  const list = Array.from({ length: 45 }, (_, i) => `t${i}`);
  assert.deepEqual(browsePage(list, 0, 't5'), { pageCount: 3, currentPage: 0, tunes: list.slice(0, 20), selectedTune: 't5' });
  assert.deepEqual(browsePage(list, 2, 't5'), { pageCount: 3, currentPage: 2, tunes: ['t40', 't41', 't42', 't43', 't44'], selectedTune: 't40' });
  assert.equal(browsePage(list, 99, null).currentPage, 2, 'a page past the end shows the last one');
  assert.equal(browsePage(list.slice(0, 40), 0, null).pageCount, 2, 'a full last page adds no empty one');
  assert.deepEqual(browsePage([], 0, 't5'), { pageCount: 1, currentPage: 0, tunes: [], selectedTune: null });
});

test('the selected playlist row is the one picked, else the one playing, else the first', () => {
  const rows = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(selectQueueTrack(rows, 'b', 'c'), [rows[1], 1]);
  assert.deepEqual(selectQueueTrack(rows, 'removed', 'c'), [rows[2], 2]);
  assert.deepEqual(selectQueueTrack(rows, null, null), [rows[0], 0]);
  assert.deepEqual(selectQueueTrack([], 'a', 'b'), [null, -1]);
});

test('the playlist splits into played, current and upcoming, in list order and with list positions', () => {
  const rows = ['a', 'b', 'c', 'd', 'e'].map(id => ({ id }));
  const groups = partitionQueue(rows, 'c', ['e', 'a', 'c']);
  assert.deepEqual(groups.map(g => [g.group, g.tracks.map(t => t.track.id + t.i)]), [['played', ['a0', 'e4']], ['current', ['c2']], ['upcoming', ['b1', 'd3']]]);
  assert.deepEqual(partitionQueue([], null, []).map(g => g.tracks.length), [0, 0, 0]);
});

test('song keys stop at the ends of the catalog and rest for a tune that is not in it', () => {
  assert.deepEqual(catalogSkips(0, 3), { previous: false, next: true });
  assert.deepEqual(catalogSkips(1, 3), { previous: true, next: true });
  assert.deepEqual(catalogSkips(2, 3), { previous: true, next: false });
  assert.deepEqual(catalogSkips(-1, 3), { previous: false, next: false });
});

test('catalog lengths become seconds between 1 and 600', () => {
  for (const [entry, seconds] of [['3:56', 236], ['1:19.500', 79], ['0:00', 1], ['15:30', 600], [undefined, null], ['', null], ['?', null]])
    assert.equal(parseLength(entry), seconds, String(entry));
});

test('the scroller names the tune and its composer, then the message', () => {
  const idle = { sharePath: null, loaded: false, playing: false, title: 'Your SID goes here', author: 'Press EJECT', customMsg: '' };
  const tune = { ...idle, sharePath: COMMANDO, title: 'Commando', author: 'Rob Hubbard' };
  assert.deepEqual(scrollTexts(idle), { songLine: 'CHIPBLASTER', scrollText: 'CHIPBLASTER   ', vizSeed: 'Your SID goes here|Press EJECT' });
  assert.deepEqual(scrollTexts(tune), { songLine: 'Commando / Rob Hubbard', scrollText: 'Commando / Rob Hubbard   ', vizSeed: COMMANDO });
  assert.equal(scrollTexts({ ...tune, customMsg: 'HELLO' }).scrollText, 'Commando / Rob Hubbard   ***   HELLO   ');
  assert.equal(scrollTexts({ ...tune, author: '' }).songLine, 'Commando');
  assert.equal(scrollTexts({ ...tune, title: 'Decoding header...' }).songLine, 'CHIPBLASTER');
  assert.equal(scrollTexts({ ...tune, sharePath: null, loaded: true }).songLine, 'Commando / Rob Hubbard', 'a file from the computer has no path');
});

test('door lettering splits between two letters near the middle, never beside a space', () => {
  assert.deepEqual(splitLine('CHIPBLASTER'), ['CHIPBL', 'ASTER']);
  assert.deepEqual(splitLine('TWIN SPEAKER SYSTEM'), ['TWIN SPEAK', 'ER SYSTEM']);
  for (const text of ['YM CHIP SOUND', 'AY CHIP SOUND', 'PAULA CHIP SOUND', 'NES CHIP SOUND']) {
    const [a, b] = splitLine(text);
    assert.equal(a + b, text);
    assert.match(a, /[^ ]$/); assert.match(b, /^[^ ]/);
    assert.ok(Math.abs(a.length - b.length) <= 3, `${a}|${b} is lopsided`);
  }
});

test('the sleep timer leaves the sound alone until the last minute, then turns it down without a jump', () => {
  assert.equal(sleepGain(30 * 60_000), 1);
  assert.equal(sleepGain(60_000), 1);
  let before = 1;
  for (let ms = 59_000; ms >= 0; ms -= 1000) {
    const now = sleepGain(ms);
    assert.ok(now < before && before - now < 0.04, `${ms} ms: ${before} to ${now}`);
    before = now;
  }
  assert.equal(before, 0);
  assert.equal(sleepGain(-5000), 0, 'a page that wakes up late is silent, not loud');
});

test('the sleep timer counts whole minutes, and the last one is 1', () => {
  assert.equal(sleepMinutes(30 * 60_000), 30);
  assert.equal(sleepMinutes(29 * 60_000 + 1), 30);
  assert.equal(sleepMinutes(1), 1);
  assert.equal(sleepMinutes(-1), 0);
});

test('the seek bar spans the tune, or whole minutes ahead of the tape when the length is not known', () => {
  assert.equal(seekRange(236, 500), 236);
  assert.equal(seekRange(null, 0), 60);
  assert.equal(seekRange(null, 30), 60);
  assert.equal(seekRange(null, 31), 120);
  assert.equal(seekRange(null, 599), 600);
});

test('share links that are out in the world keep their ids', () => {
  assert.equal(tuneId('MUSICIANS/H/Hubbard_Rob/Commando.sid'), '2gvidz7if1');
});
