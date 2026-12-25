// The catalog file, the code that reads it and the script that renews it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeCatalog, encodeCatalog } from '../src/catalog-format.ts';

const TEXT = 'DEMOS/A-F/\nAce\nBee.v2\nMUSICIANS/H/\nHub\nDEMOS/A-F/\nCee\n\n0:56 1:17\n\n12:03\n3:00\n';
const PATHS = ['DEMOS/A-F/Ace.sid', 'DEMOS/A-F/Bee.v2.sid', 'MUSICIANS/H/Hub.sid', 'DEMOS/A-F/Cee.sid'];
const LENGTHS = [['0:56', '1:17'], [], ['12:03'], ['3:00']];

test('the catalog text gives the paths in their order and the lengths of each tune', () => {
  const catalog = decodeCatalog(TEXT);
  assert.deepEqual(catalog.paths, PATHS);
  assert.deepEqual(PATHS.map(catalog.lengths), LENGTHS);
  assert.deepEqual(catalog.lengths('DEMOS/A-F/Gone.sid'), []);
});

test('the catalog is written in the form it is read in, and a path that does not fit is refused', () => {
  assert.equal(encodeCatalog(PATHS, p => LENGTHS[PATHS.indexOf(p)]), TEXT);
  for (const path of ['Loose.sid', 'DEMOS/Tune.mus', 'DEMOS/.sid', 'DEMOS/Two\nLines.sid']) assert.throws(() => encodeCatalog([path], () => []), /Not a path/);
});

test('a catalog that was cut off is an error, not a short list', () => {
  for (const end of [30, TEXT.length - 6, TEXT.length - 1]) assert.throws(() => decodeCatalog(TEXT.slice(0, end)), /not complete/, `cut at ${end}`);
});

test('the bundled catalog is whole: every tune once, each with its lengths', () => {
  const { paths, lengths } = decodeCatalog(readFileSync(new URL('../src/hvsc-catalog.txt', import.meta.url), 'utf8'));
  assert.ok(paths.length > 60_000, `${paths.length} tunes`);
  assert.equal(new Set(paths).size, paths.length);
  assert.ok(paths.includes('MUSICIANS/H/Hubbard_Rob/Commando.sid'));
  assert.deepEqual(paths.filter(p => lengths(p).some(l => !/^\d+:\d\d(\.\d+)?$/.test(l))), []);
  assert.ok(paths.filter(p => lengths(p).length).length > 50_000, 'nearly all tunes have lengths');
});

test('merging a new list keeps lengths and order, retires what is gone and brings back what returns', () => {
  const folder = mkdtempSync(join(tmpdir(), 'catalog-'));
  try {
    writeFileSync(join(folder, 'hvsc-catalog.txt'), TEXT);
    writeFileSync(join(folder, 'hvsc-retired.json'), '["DEMOS/Back.sid","DEMOS/Lost.sid"]');
    writeFileSync(join(folder, 'new.json'), JSON.stringify(['DEMOS/Back.sid', PATHS[0], 'DEMOS/A-F/New.sid', PATHS[3]]));
    execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/merge-catalog.mjs', import.meta.url)), join(folder, 'new.json'), folder]);
    assert.equal(readFileSync(join(folder, 'hvsc-catalog.txt'), 'utf8'), 'DEMOS/\nBack\nDEMOS/A-F/\nAce\nNew\nCee\n\n\n0:56 1:17\n\n3:00\n');
    assert.deepEqual(JSON.parse(readFileSync(join(folder, 'hvsc-retired.json'), 'utf8')), ['DEMOS/A-F/Bee.v2.sid', 'DEMOS/Lost.sid', 'MUSICIANS/H/Hub.sid']);
  } finally { rmSync(folder, { recursive: true }); }
});
