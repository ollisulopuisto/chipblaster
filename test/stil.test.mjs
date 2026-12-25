// The list below is made up, in the format of the STIL.
import test from 'node:test';
import assert from 'node:assert/strict';
import { findNotes, pickSid, writtenFor } from '../src/stil.ts';

const STIL = `# SID Tune Information List

### /MUSICIANS/ ####

/MUSICIANS/T/Tester_Ann/
COMMENT: Wrote her own
         player.

/MUSICIANS/T/Tester_Ann/Run.sid
COMMENT: Made in one
         night: honestly.
(#1)
  TITLE: First [from Album] (0:00-1:10)
 ARTIST: Some Band
  TITLE: Second
 ARTIST: Other Band
(#12)
   NAME: High score
 AUTHOR: Bo Tester

/MUSICIANS/T/Tester_Ann/Run.sid.sid
COMMENT: Another file.

/MUSICIANS/T/Tester_Ann/Last+One.sid
  TITLE: The end`.replace(/\n/g, '\r\n');

test('the notes on a tune are read by sub-tune, with wrapped lines joined and the composer\'s folder beside them', () => {
  assert.deepEqual(findNotes(STIL, 'MUSICIANS/T/Tester_Ann/Run.sid'), {
    tune: [
      { song: null, notes: [{ kind: 'COMMENT', text: 'Made in one night: honestly.' }] },
      { song: 1, notes: [{ kind: 'TITLE', text: 'First [from Album] (0:00-1:10)' }, { kind: 'ARTIST', text: 'Some Band' }, { kind: 'TITLE', text: 'Second' }, { kind: 'ARTIST', text: 'Other Band' }] },
      { song: 12, notes: [{ kind: 'NAME', text: 'High score' }, { kind: 'AUTHOR', text: 'Bo Tester' }] },
    ],
    folder: [{ kind: 'COMMENT', text: 'Wrote her own player.' }],
  });
});

test('the last entry is read to its end, and signs in a name are taken as they are', () => {
  assert.deepEqual(findNotes(STIL, 'MUSICIANS/T/Tester_Ann/Last+One.sid').tune, [{ song: null, notes: [{ kind: 'TITLE', text: 'The end' }] }]);
});

test('a tune that is not in the list has no notes', () => {
  assert.deepEqual(findNotes(STIL, 'MUSICIANS/X/Run.sid'), { tune: [], folder: [] });
  assert.deepEqual(findNotes(STIL, 'MUSICIANS/T/Tester_Ann/RunXsid').tune, []);
});

test('the clock and chip come from the header, and an old or silent header says nothing', () => {
  const header = (version, flags) => { const h = new Uint8Array(0x7c); h[5] = version; h[0x77] = flags; return h; };
  assert.equal(writtenFor(header(2, 0b010100)), 'PAL, 6581');
  assert.equal(writtenFor(header(3, 0b101000)), 'NTSC, 8580');
  assert.equal(writtenFor(header(2, 0b111100)), 'PAL or NTSC, 6581 or 8580');
  assert.equal(writtenFor(header(2, 0b100000)), '8580');
  assert.equal(writtenFor(header(2, 0)), '');
  assert.equal(writtenFor(header(1, 0b010100)), '');
});

test('of the dropped files the first SID is taken', () => {
  assert.deepEqual(pickSid([{ name: 'cover.png' }, { name: 'A.SID' }, { name: 'b.sid' }]), { name: 'A.SID' });
  assert.equal(pickSid([{ name: 'sid.txt' }]), null);
});
