// Save the original src/sid-loop.ts to scripts/.sid-loop-base.ts; run with Node 22+.
import assert from 'node:assert/strict';
import { findLoop as base } from './.sid-loop-base.ts';
import { findLoop as head } from '../src/sid-loop.ts';

let seed = 9;
const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0);
for (const n of [9000, 45000]) {
  const pattern = Uint32Array.from({ length: 347 }, random);
  for (const kind of ['random', 'repeat', 'constant']) {
    const hashes = Uint32Array.from({ length: n }, (_, i) => kind === 'constant' ? 7
      : kind === 'random' || i < 200 ? random() : pattern[(i - 200) % pattern.length]);
    const times = Float64Array.from({ length: n }, (_, i) => i / 50);
    const log = { hashes, coarse: hashes, times };
    assert.deepEqual(base(log), head(log));
    const samples = [[], []], fns = [base, head];
    for (let trial = -3; trial < 9; trial++) {
      for (const i of trial % 2 === 0 ? [0, 1] : [1, 0]) {
        const start = performance.now();
        fns[i](log);
        if (trial >= 0) samples[i].push(performance.now() - start);
      }
    }
    console.log(n, kind, ...samples.map(data => data.toSorted((a, b) => a - b)[4].toFixed(3)));
  }
}
