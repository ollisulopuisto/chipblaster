import assert from 'node:assert/strict';
import test from 'node:test';
import { findLoop } from '../src/sid-loop.ts';

function reference(log) {
  for (const coarse of [false, true]) {
    const h = coarse ? log.coarse : log.hashes;
    const n = h.length;
    if (n < 2) continue;
    const min = Math.max(1, Math.ceil(10 * n / log.times[n - 1]));
    let best = null;
    for (let p = 100; p <= n - min; p++) {
      let run = 0;
      while (run + p < n && h[n - 1 - run] === h[n - 1 - p - run]) run++;
      if (run >= min && (!best || run > best.run)) best = { p, run };
    }
    if (best) {
      const at = log.hashes.length - best.run - best.p;
      return { start: log.times[at], period: log.times[at + best.p] - log.times[at], coarse };
    }
  }
  return null;
}

test('loop scan matches a backward comparison for generated exact and coarse logs', () => {
  let seed = 513;
  const pick = (max) => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) >>> 12) % max;
  for (let trial = 0; trial < 360; trial++) {
    const n = trial < 2 ? trial : 250 + pick(1600);
    const repeating = trial % 3 !== 0;
    const period = [1, 25, 100, 101, 173, 400][trial % 6];
    const intro = pick(150);
    const pattern = Uint32Array.from({ length: period }, () => pick(32));
    const clean = Uint32Array.from({ length: n }, (_, i) => i < intro || !repeating ? pick(1024) : pattern[(i - intro) % period]);
    const hashes = trial % 5 === 0 ? clean.map((v, i) => i % 31 === 0 ? v + 1024 : v) : clean;
    const times = Float64Array.from({ length: n }, (_, i) => i / 50 + (i % 2) / 1000);
    const log = { hashes, coarse: clean, times };
    assert.deepEqual(findLoop(log), reference(log), `trial ${trial}`);
  }
});

test('constant hashes pick the shortest allowed period, including the exact cutoff', () => {
  const hashes = new Uint32Array(625);
  const times = Float64Array.from({ length: hashes.length }, (_, i) => i / 50);
  assert.deepEqual(findLoop({ hashes, coarse: hashes, times }), { start: 0, period: 2, coarse: false });
  times[times.length - 1] = 0;
  assert.equal(findLoop({ hashes, coarse: hashes, times }), null);
});

test('a constant tail uses no more than linear hash reads', () => {
  const n = 2400;
  let reads = 0;
  const values = new Uint32Array(n);
  const hashes = new Proxy(values, {
    get(values, key) {
      if (key !== 'length') reads++;
      return values[key];
    },
  });
  const times = Float64Array.from({ length: n }, (_, i) => i / 50);
  assert.deepEqual(findLoop({ hashes, coarse: hashes, times }), { start: 0, period: 2, coarse: false });
  assert.ok(reads < 12 * n, `${reads} hash reads for ${n} frames`);
  values[0] = 1;
  values[211] = 2;
  reads = 0;
  assert.deepEqual(findLoop({ hashes, coarse: hashes, times }),
    reference({ hashes: values, coarse: values, times }));
  assert.ok(reads < 12 * n, `${reads} hash reads for a nearly constant ${n}-frame log`);
});
