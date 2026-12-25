import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../worker/lastfm-signer/index.js';
import { LastfmClient } from '../src/lastfm.ts';
import { tone } from './browser/tunes.mjs';

const ENV = { LASTFM_API_KEY: 'k'.repeat(32), LASTFM_SECRET: 'secret', ALLOWED_ORIGINS: 'https://here.example' };
const ask = (method, params) => worker.fetch(new Request('https://signer.example/sign', {
  method: 'POST', headers: { Origin: 'https://here.example' }, body: JSON.stringify({ method, params }),
}), ENV);

test('the signer signs the calls the player makes', async () => {
  const track = { artist: 'Rob Hubbard', track: 'The Method: track 1', album: 'High Voltage SID Collection', duration: '230', sk: 'abc' };
  for (const [method, params] of [['auth.getSession', { token: 'abc' }], ['track.updateNowPlaying', track], ['track.scrobble', { ...track, timestamp: '1700000000' }]])
    assert.match((await (await ask(method, params)).json()).api_sig, /^[0-9a-f]{32}$/, method);
});

test('the signer refuses a call hidden in a value or in an unknown parameter', async () => {
  const hidden = 'methodauth.getMobileSessionpasswordxusernameyz';
  for (const params of [{ b: 'harmless' }, { b: 'x' + hidden }, { album: `xapi_key${ENV.LASTFM_API_KEY}${hidden}` }, { track: 'x' + hidden.toUpperCase() }]) {
    const reply = await ask('track.scrobble', params);
    assert.equal(reply.status, 400);
    assert.equal((await reply.json()).api_sig, undefined);
  }
});

test('a Last.fm token is traded only for a login that this browser began', async t => {
  const store = new Map(), calls = [];
  const put = (name, value) => { const was = Object.getOwnPropertyDescriptor(globalThis, name); Object.defineProperty(globalThis, name, { value, configurable: true, writable: true }); t.after(() => was ? Object.defineProperty(globalThis, name, was) : delete globalThis[name]); };
  put('localStorage', { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) });
  put('location', { origin: 'https://here.example', pathname: '/', href: '' });
  put('history', { replaceState: (_s, _t, url) => { location.href = new URL(url, location.origin).href; } });
  put('fetch', async url => { calls.push(url); return Response.json(String(url).endsWith('/sign') ? { api_key: 'k', api_sig: 's' } : { session: { name: 'someone', key: 'key' } }); });
  const back = async () => { location.href = 'https://here.example/?token=abc&tune=x'; return new LastfmClient().finishConnect(); };

  assert.equal(await back(), false, 'a link from someone else');
  assert.equal(calls.length, 0);
  assert.equal(location.href, 'https://here.example/?tune=x', 'the token leaves the address all the same');
  new LastfmClient().connect();
  assert.equal(await back(), true, 'the way back from Last.fm');
  assert.equal(await back(), false, 'each login counts once');
  new LastfmClient().connect();
  const now = Date.now;
  t.after(() => { Date.now = now; });
  Date.now = () => now() + 2 * 3_600_000;
  assert.equal(await back(), false, 'a login begun two hours ago');
});

const scan = async (bytes, seconds) => {
  const replies = [];
  globalThis.self = { postMessage: r => replies.push(r) };
  await import('../src/loop-worker.ts?' + Math.random());
  globalThis.self.onmessage({ data: { id: 1, bytes: new Uint8Array(bytes), subtune: 0, seconds, primary: 6581, secondary: 0 } });
  delete globalThis.self;
  return replies[0];
};

test('the loop scan gives up on a tune whose player is called without pause', async () => {
  const good = await scan(tone(), 20);
  assert.equal(good.error, undefined);
  assert.equal(good.scanned, 20);
  // Timed by the CIA, with a play routine that sets the timer to zero.
  const header = tone().subarray(0, 0x7c);
  header.writeUInt32BE(1, 0x12);
  header.writeUInt16BE(0x100b, 10);
  const bad = await scan(Buffer.concat([header, Buffer.from([0xa9, 0, 0x8d, 4, 0xdc, 0x8d, 5, 0xdc, 0x60, 0xea, 0xea, 0x60])]), 20);
  assert.equal(bad.loop, null);
  assert.match(bad.error, /too often/);
});

test('a tune whose load address stands in the header is loaded whole', async () => {
  const { default: SidCore } = await import('../src/vendor/sid-core.js');
  const registers = bytes => {
    const core = new SidCore(44100, 0), log = { hashes: [], coarse: [], times: [] };
    core.setSIDModels(6581, 0); core.loadbuffer(new Uint8Array(bytes), 0); core.start(0); core.pause();
    core.attachFrameLog(log); core.skip(4096);
    return log.hashes.at(-1);
  };
  const inHeader = tone();
  // The same tune with its load address at the head of the data instead.
  const inData = Buffer.concat([inHeader.subarray(0, 0x7c), Buffer.from([0x00, 0x10]), inHeader.subarray(0x7c)]);
  inData.writeUInt16BE(0, 8);
  assert.ok(registers(inData));
  assert.equal(registers(inHeader), registers(inData));
});
