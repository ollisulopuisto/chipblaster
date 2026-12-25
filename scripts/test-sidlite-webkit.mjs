// After npm run build: xvfb-run -a env WEBKIT_MINIBROWSER=/path/to/MiniBrowser node scripts/test-sidlite-webkit.mjs
// Run under an existing display without xvfb-run. No external tune or network service is needed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile, readdir } from 'node:fs/promises';

const assets = new URL('../dist/assets/', import.meta.url);
const page = await readFile(new URL('../test/sidlite-reloads.html', import.meta.url));
const workerNames = (await readdir(assets)).filter(file => /^fp-worker-[\w-]+\.js$/.test(file));
assert.equal(workerNames.length, 1, 'Expected one fp-worker bundle. Run npm run build first.');

const contentTypes = { js: 'text/javascript', wasm: 'application/wasm' };
let resolveResult;
const result = new Promise(resolve => { resolveResult = resolve; });
const server = createServer(async (req, res) => {
  const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
  if (req.method === 'POST' && pathname === '/result') {
    let body = '';
    for await (const part of req) {
      body += part;
      if (body.length > 16_384) return res.writeHead(413).end();
    }
    res.writeHead(204).end();
    resolveResult(body);
  } else if (pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(page);
  } else {
    const asset = /^\/assets\/([\w.-]+\.(js|wasm))$/.exec(pathname);
    if (!asset) return res.writeHead(404).end();
    try {
      const file = await readFile(new URL(asset[1], assets));
      res.writeHead(200, { 'Content-Type': contentTypes[asset[2]] }).end(file);
    } catch {
      res.writeHead(404).end();
    }
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const url = new URL(`http://127.0.0.1:${server.address().port}`);
url.searchParams.set('worker', `/assets/${workerNames[0]}`);
const browser = spawn(process.env.WEBKIT_MINIBROWSER || 'MiniBrowser', [url.href], { stdio: 'inherit' });
const stopped = new Promise((_, reject) => {
  browser.once('error', reject);
  browser.once('exit', (code, signal) => reject(new Error(`MiniBrowser exited before reporting (${code ?? signal})`)));
});
let timer;
const timeout = new Promise((_, reject) => {
  timer = setTimeout(() => reject(new Error('MiniBrowser did not report within 90 seconds')), 90_000);
});
try {
  const runs = JSON.parse(await Promise.race([result, stopped, timeout]));
  for (const run of runs) {
    console.log(`${run.engine} ${run.sampleRate} Hz: ${run.chunks.length}/${run.expected} chunks`, run.error ?? '');
  }
  assert.deepEqual(runs.map(run => [run.engine, run.sampleRate, run.expected]), [
    ['sidlite', 44100, 4], ['residfp', 44100, 4], ['sidlite', 48000, 3],
  ]);
  for (const { engine, sampleRate, expected, chunks, error } of runs) {
    const name = `${engine} at ${sampleRate} Hz`;
    assert.equal(error, undefined, `${name}: ${error}`);
    assert.deepEqual(chunks.map(chunk => chunk.gen), Array.from({ length: expected }, (_, i) => i + 1), name);
    for (const { gen, lengths, peaks } of chunks) {
      assert.deepEqual(lengths, [4096, 4096], `${name}, load ${gen} must produce a full stereo chunk`);
      assert.ok(peaks.every(peak => peak > 0.001 && peak <= 1), `${name}, load ${gen} must produce audible PCM`);
    }
  }
} finally {
  clearTimeout(timer);
  browser.kill();
  server.close();
}
