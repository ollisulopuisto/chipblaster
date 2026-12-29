import { test as base, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { decodeCatalog } from '../../src/catalog-format.ts';
import { hertz, tone } from './tunes.mjs';

const COMMANDO = 'MUSICIANS/H/Hubbard_Rob/Commando.sid';
const CATALOG = decodeCatalog(readFileSync(new URL('../../src/hvsc-catalog.txt', import.meta.url), 'utf8')).paths;
// Tunes that lie next to each other in the catalog get different notes, so the ear can tell which one plays.
const pitchOf = (path) => 0x1000 + (CATALOG.indexOf(path) % 8) * 0x400;
const link = (path) => '/?tune=' + encodeURIComponent(path);

// Every tune comes from tunes.mjs, nothing else leaves the machine, and an error in the page fails the test.
const test = base.extend({
  chips: [1, { option: true }],
  page: async ({ page, chips, baseURL }, use) => {
    const errors = [];
    await page.addInitScript(listen);
    page.on('pageerror', e => errors.push(e.message));
    // When an engine breaks, the app says so here and lets the old engine play on. Blocked requests are the test's own doing.
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text()); });
    await page.route(url => !url.href.startsWith(baseURL) && url.protocol.startsWith('http'), r => /modland/.test(r.request().url())
      ? r.fulfill({ body: tone({ chips, pitch: pitchOf(decodeURIComponent(r.request().url().split('/HVSC/')[1])) }), headers: { 'access-control-allow-origin': '*' } })
      : r.abort());
    await use(page);
    expect(errors, 'errors in the page').toEqual([]);
  },
});

const playKey = (page) => page.locator('.play-depth');
const songKey = (page, which) => page.locator('.transport-controls').getByLabel(which + ' song');
// Listens to what is really sent to the speakers. The meters' own figure stays at its last value when the music ends.
const listen = () => {
  const taps = window.__taps = new Map(), connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      if (!taps.has(to.context)) { const a = to.context.createAnalyser(); a.fftSize = 4096; taps.set(to.context, a); }
      connect.call(this, taps.get(to.context));
    }
    return connect.call(this, to, ...rest);
  };
};
const peak = (page) => page.evaluate(() => {
  let top = 0;
  for (const [context, tap] of window.__taps) {
    if (context.state !== 'running') continue;
    const wave = new Float32Array(tap.fftSize); tap.getFloatTimeDomainData(wave);
    for (const v of wave) top = Math.max(top, Math.abs(v));
  }
  return top;
});
const sounds = (page) => expect.poll(() => peak(page), { message: 'the output should carry a signal', timeout: 15_000 }).toBeGreaterThan(0.01);
const silent = (page) => expect.poll(() => peak(page), { message: 'the output should be silent' }).toBeLessThan(0.001);
// The strongest frequency in the output, in hertz.
const note = (page) => page.evaluate(() => {
  for (const [context, tap] of window.__taps) {
    if (context.state !== 'running') continue;
    const bins = new Float32Array(tap.frequencyBinCount); tap.getFloatFrequencyData(bins);
    const top = bins.indexOf(Math.max(...bins));
    if (bins[top] > -60) return top * context.sampleRate / tap.fftSize;
  }
  return 0;
});
const plays = (page, path) => expect.poll(async () => Math.abs(await note(page) - hertz(pitchOf(path))), { message: `the note of ${path} should sound`, timeout: 15_000 }).toBeLessThan(18);
async function open(page, url = '/') {
  await page.goto(url);
  await expect(page.locator('.play-depth')).toBeAttached();
  // A shut case draws no meters, so the panel has to be open.
  const handle = page.locator('.handle-toggle');
  if (await handle.getAttribute('aria-expanded') !== 'true') await handle.click();
  await expect(handle).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('.play-depth')).toBeVisible();
}
const browse = (page) => page.getByLabel('Eject and open tune browser').click();

for (const enhanced of [false, true]) test(`a shared tune plays, pauses and stops, ${enhanced ? 'enhanced' : 'lite'} engine`, async ({ page }) => {
  await page.addInitScript(on => localStorage.setItem('chipblaster-enhanced', on ? 'on' : 'off'), enhanced);
  await open(page, link(COMMANDO));
  await expect(playKey(page)).toBeEnabled();
  await playKey(page).click();
  await expect(playKey(page)).toHaveClass(/depth-play/);
  await plays(page, COMMANDO);
  await playKey(page).click();
  await expect(playKey(page)).toHaveClass(/depth-pause/);
  await silent(page);
  await playKey(page).click();
  await sounds(page);
  await page.getByLabel('Stop immediately').click();
  await expect(playKey(page)).toHaveClass(/depth-stop/);
  await silent(page);
});

// Holds the tune back until the returned function is called, as a slow archive does.
const holdTune = async (page) => {
  let release;
  const held = new Promise(done => { release = done; });
  await page.route(/modland/, async r => { await held; await r.fallback(); });
  return release;
};

test('a press on play while the tune is still being fetched starts it when it arrives', async ({ page }) => {
  const release = await holdTune(page);
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await expect(playKey(page)).toHaveClass(/depth-play/);
  await page.waitForTimeout(300);
  release();
  await plays(page, COMMANDO);
  await expect(playKey(page)).toHaveClass(/depth-play/);
});

for (const [what, answer] of [['cannot be fetched', { status: 503 }], ['is no SID file', { body: 'x'.repeat(500), headers: { 'access-control-allow-origin': '*' } }]])
  test(`the play key comes back up when the tune ${what}`, async ({ page }) => {
    let release;
    const held = new Promise(done => { release = done; });
    await page.route(/modland/, async r => { await held; await r.fulfill(answer); });
    await open(page, link(COMMANDO));
    await playKey(page).click();
    await expect(playKey(page)).toHaveClass(/depth-play/);
    release();
    await expect(playKey(page)).toHaveClass(/depth-stop/);
  });

test('a stop takes back a press on play made while the tune is being fetched', async ({ page }) => {
  const release = await holdTune(page);
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await page.getByLabel('Stop immediately').click();
  release();
  await expect(page.locator('.transport-controls').getByLabel('Next song')).toBeEnabled();
  await page.waitForTimeout(1500);
  await expect(playKey(page)).toHaveClass(/depth-stop/);
  await silent(page);
  await playKey(page).click();
  await plays(page, COMMANDO);
});

for (const enhanced of [false, true]) test(`sound asked for while a tune is loading is no error, ${enhanced ? 'enhanced' : 'lite'} engine`, async ({ page }) => {
  await page.addInitScript(on => {
    localStorage.setItem('chipblaster-enhanced', on ? 'on' : 'off');
    // Stands between the engine and the part that plays the sound, and asks for more just after each order to load.
    const post = Worker.prototype.postMessage;
    let ask = () => {};
    window.__asked = 0;
    Worker.prototype.postMessage = function (m, ...rest) {
      if (m?.type === 'init') {
        const between = new MessageChannel(), sink = m.port;
        sink.onmessage = e => between.port1.postMessage(e.data);
        between.port1.onmessage = e => sink.postMessage(e.data);
        ask = () => { window.__asked++; between.port1.postMessage({ type: 'need', frames: 4096 }); };
        return post.call(this, { ...m, port: between.port2 }, [between.port2]);
      }
      post.call(this, m, ...rest);
      if (['load', 'start', 'stop'].includes(m?.type)) for (const ms of [0, 2, 5, 10, 20]) setTimeout(ask, ms);
    };
  }, enhanced);
  await open(page, link(COMMANDO));
  for (let i = 0; i < 3; i++) {
    await playKey(page).click();
    await plays(page, COMMANDO);
    await page.getByLabel('Stop immediately').click();
    await silent(page);
  }
  expect(await page.evaluate(() => window.__asked)).toBeGreaterThan(10);
});

// The engine changes while a tune plays: the new one winds on to the same place and then plays on. Winding is quick in the lite engine and takes seconds in the enhanced one.
const changeWhilePlaying = async (page, from) => {
  await page.addInitScript(on => localStorage.setItem('chipblaster-enhanced', on), from);
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await sounds(page);
  await expect.poll(async () => Number(await page.getByLabel('Tape position').inputValue())).toBeGreaterThan(2);
  if (await page.locator('.setup-lid').getAttribute('aria-expanded') !== 'true') await page.locator('.setup-lid').click();
  await page.evaluate(() => { document.querySelector('.core-key').click(); document.querySelector('[aria-label="Stop immediately"]').click(); });
};

test('a stop holds while the sound engine is being changed', async ({ page }) => {
  await changeWhilePlaying(page, 'on');
  await page.waitForTimeout(3000);
  await expect(playKey(page)).toHaveClass(/depth-stop/);
  await silent(page);
});

test('the play key works right after a stop while the sound engine is being changed', async ({ page }) => {
  await changeWhilePlaying(page, 'off');
  await page.waitForTimeout(300);
  await playKey(page).click();
  await plays(page, COMMANDO);
  await page.waitForTimeout(3000);
  await expect(playKey(page)).toHaveClass(/depth-play/);
  await plays(page, COMMANDO);
});

test('the next song key plays the next tune of the catalog, time after time', async ({ page }) => {
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await plays(page, COMMANDO);
  for (let i = 1; i <= 3; i++) {
    await songKey(page, 'Next').click();
    await expect(playKey(page), 'the new tune waits for the play key').toHaveClass(/depth-stop/);
    await playKey(page).click();
    await plays(page, CATALOG[CATALOG.indexOf(COMMANDO) + i]);
  }
});

test('search finds a tune, the star saves it, and it is still saved after a reload', async ({ page }) => {
  await open(page);
  await browse(page);
  await page.locator('#sid-catalog input').first().fill('hubbard commando');
  const row = page.locator('.hvsc-list .hvsc-row', { hasText: 'Commando' }).first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await page.getByLabel('Save the selected tune').click();
  await expect(row.getByLabel('Saved')).toBeVisible();
  await page.reload();
  await open(page);
  await browse(page);
  await page.getByLabel('Show saved tunes only').click();
  await expect(page.locator('.hvsc-list .hvsc-row')).toHaveCount(1);
  await expect(page.locator('.hvsc-list .hvsc-row')).toContainText('Commando');
});

test('the song keys walk the playlist and rest at its ends', async ({ page }) => {
  await open(page);
  await browse(page);
  await page.locator('#sid-catalog input').first().fill('hubbard');
  const rows = page.locator('.hvsc-list .hvsc-row');
  for (const i of [0, 1]) {
    await rows.nth(i).click();
    await page.getByLabel('Add the selected tune to the queue').click();
  }
  await page.getByRole('switch', { name: 'Playlist mode' }).click();
  const list = page.locator('.playlist-rows');
  await expect(list.locator('.dir-row')).toHaveCount(2);
  await list.locator('.dir-row').first().dblclick();
  await expect(list.locator('li.current')).toHaveCount(1);
  await expect(list.locator('li.upcoming')).toHaveCount(1);
  await expect(songKey(page, 'Previous')).toBeDisabled();
  await page.locator('.catalog-mobile-close').click(); // the song keys are on the other side of the panel
  await songKey(page, 'Next').click();
  await expect(songKey(page, 'Next')).toBeDisabled();
  await expect(list.locator('li.played')).toHaveCount(1);
  await expect(list.locator('li.upcoming')).toHaveCount(0);
  await expect(songKey(page, 'Previous')).toBeEnabled();
});

test('the speaker doors change the speakers; a press on a speaker does not', async ({ page }) => {
  await open(page);
  const plate = page.locator('.base-plate'), isMono = async () => /plate-mono/.test(await plate.getAttribute('class'));
  const before = await isMono();
  await page.locator('.speaker-door.left').click({ position: { x: 20, y: 40 } });
  await expect.poll(isMono).toBe(!before);
  await page.locator('.speaker-door.right').click({ position: { x: 20, y: 40 } });
  await expect.poll(isMono).toBe(before);
  const openRecess = page.locator(before ? '.speaker-recess.middle' : '.speaker-recess.left');
  await openRecess.scrollIntoViewIfNeeded();
  // The doors are still sliding; wait until neither covers the speaker.
  const middleOf = async () => { const b = await openRecess.boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
  await expect.poll(async () => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y)?.closest('.speaker-recess'), await middleOf())).toBe(true);
  await page.mouse.click(...await middleOf());
  await page.waitForTimeout(500);
  expect(await isMono()).toBe(before);
});

test('the speaker doors are heavy: they take their time, and they knock back off the stop', async ({ page }) => {
  await page.clock.install();
  await open(page);
  const track = page.locator('.speaker-track');
  await expect(track).toHaveAttribute('data-rest', /^(on|off)$/);
  // The clock of the page stands still and is moved on by hand, so a busy machine measures the same.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  const door = () => page.evaluate(() => Number(document.querySelector('.speaker-door').style.transform.match(/-?[\d.]+/)[0]) / 100);
  for (const way of ['there', 'back']) {
    const from = await door(), rest = await track.getAttribute('data-rest'), notes = [0];
    await page.evaluate(() => document.querySelector('.speaker-door').click());
    await expect(page.locator('.base-plate')).toHaveClass(rest === 'on' ? /plate-mono/ : /^(?!.*plate-mono)/);
    while (notes.length < 120) { await page.clock.runFor(16); notes.push(Math.abs(await door() - from)); }
    const stop = notes.findIndex(p => p > .95);
    expect.soft(stop * 16, `milliseconds to the stop, ${way}`).toBeGreaterThan(740);
    const turned = notes.findIndex((p, k) => k > stop && p < notes[k - 1]);
    expect.soft(turned < 0 ? 0 : 1 - Math.min(...notes.slice(turned)), `knock back off the stop, ${way}`).toBeGreaterThan(.025);
    expect(notes.at(-1), `at rest, ${way}`).toBe(1);
  }
});

test('the speaker doors say that they rest only once they do, not while they knock against the stop', async ({ page }) => {
  await page.clock.install();
  await open(page);
  const track = page.locator('.speaker-track');
  await expect(track).toHaveAttribute('data-rest', /^(on|off)$/);
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
  // The doors reach the stop somewhere within a picture. Pressed at eight moments, 2 ms apart, they reach it at every point there is.
  for (let trip = 0; trip < 8; trip++) {
    const from = await track.getAttribute('data-rest');
    await page.clock.runFor(16 * 5 + 2);
    await page.evaluate(() => document.querySelector('.speaker-door').click());
    await expect(page.locator('.base-plate')).toHaveClass(from === 'on' ? /plate-mono/ : /^(?!.*plate-mono)/);
    const told = [];
    for (let k = 0; k < 150; k++) {
      await page.clock.runFor(16);
      const now = await track.getAttribute('data-rest');
      if (now !== (told.at(-1) ?? from)) told.push(now);
    }
    expect.soft(told, `trip ${trip + 1}, from ${from}`).toEqual(['', from === 'on' ? 'off' : 'on']);
  }
});

test('nothing of the panel shows through the open tune browser', async ({ page }) => {
  await page.setViewportSize({ width: 820, height: 1050 });
  await open(page);
  // The lid is a part that sets its own visibility, so check it both shut and open.
  const showing = () => page.evaluate(() => [...document.querySelectorAll('.flip-front>.console, .flip-front>.console *, .base-plate, .base-plate *')]
    .filter(e => getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().width).map(e => e.getAttribute('class') || e.tagName));
  for (let i = 0; i < 2; i++) {
    expect((await showing()).length, 'the panel shows while the browser is shut').toBeGreaterThan(0);
    await browse(page);
    await expect.poll(showing).toEqual([]);
    await page.locator('.catalog-mobile-close').click();
    await expect.poll(async () => (await showing()).length).toBeGreaterThan(0);
    if (i === 0) {
      const lid = page.locator('.setup-lid'), was = await lid.getAttribute('aria-expanded');
      await page.locator(was === 'true' ? '.setup-tab' : '.setup-lid').click();
      await expect(lid).not.toHaveAttribute('aria-expanded', was);
      await page.waitForTimeout(900);
    }
  }
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test('the speaker doors slide by a tap and by a finger', async ({ page }) => {
    await open(page);
    const track = page.locator('.speaker-track'), left = page.locator('.speaker-door.left'), plate = page.locator('.base-plate');
    await track.scrollIntoViewIfNeeded();
    // Apart, the doors show the middle speaker; together they hide it.
    const seen = () => page.evaluate(() => { const r = document.querySelector('.speaker-recess.middle').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.speaker-recess.middle'); });
    if (await seen()) { await left.tap({ position: { x: 20, y: 30 } }); }
    await expect.poll(seen).toBe(false);
    await expect(track).toHaveAttribute('data-rest', 'on');
    await left.tap({ position: { x: 20, y: 30 } });
    await expect.poll(seen).toBe(true);
    await expect(plate).toHaveClass(/plate-mono/);
    await expect(track).toHaveAttribute('data-rest', 'off');
    const box = await left.boundingBox(), finger = await page.context().newCDPSession(page);
    const touch = (type, x) => finger.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y: box.y + 30 }] });
    const from = box.x + box.width / 2;
    await touch('touchStart', from);
    for (let i = 1; i <= 8; i++) await touch('touchMove', from + box.width * i / 9);
    await touch('touchEnd');
    await expect(track).toHaveAttribute('data-rest', 'on');
    await expect(plate).not.toHaveClass(/plate-mono/);
    expect(await seen()).toBe(false);
  });
});

test('the control hatch opens and closes', async ({ page }) => {
  await open(page);
  const lid = page.locator('.setup-lid'), was = await lid.getAttribute('aria-expanded');
  const press = async () => page.locator(await lid.getAttribute('aria-expanded') === 'true' ? '.setup-tab' : '.setup-lid').click();
  await press();
  await expect(lid).toHaveAttribute('aria-expanded', was === 'true' ? 'false' : 'true');
  await page.waitForTimeout(900);
  await press();
  await expect(lid).toHaveAttribute('aria-expanded', was);
});

test('the sleep timer fades the last minute, stops the music and goes back to off', async ({ page }) => {
  // Level match slowly changes the loudness by itself.
  await page.addInitScript(() => localStorage.setItem('chipblaster.leveler', 'off'));
  await page.clock.install();
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await sounds(page);
  const loudest = async () => { let top = 0; for (let i = 0; i < 8; i++) { top = Math.max(top, await peak(page)); await page.waitForTimeout(60); } return top; };
  // A tune can start with a short click louder than its music: full loudness is what two readings in a row agree on.
  let full = 0;
  await expect.poll(async () => { const was = full; full = await loudest(); return Math.abs(full - was) / full; }, { message: 'the loudness should settle' }).toBeLessThan(0.05);
  if (await page.locator('.setup-lid').getAttribute('aria-expanded') !== 'true') await page.locator('.setup-lid').click();
  const place = (name) => page.getByRole('radiogroup', { name: 'Sleep timer' }).getByRole('radio', { name });
  await place('30 minutes').click();
  await expect(page.getByRole('radiogroup', { name: 'Sleep timer' })).toHaveAttribute('title', /30 min left/);
  await page.clock.fastForward('28:00');
  await expect(page.getByRole('radiogroup', { name: 'Sleep timer' })).toHaveAttribute('title', /2 min left/);
  expect(await loudest()).toBeGreaterThan(full * 0.8);
  await page.clock.fastForward('01:30');
  await expect.poll(loudest, { message: 'the sound should be turned down' }).toBeLessThan(full * 0.4);
  expect(await loudest(), 'but not off yet').toBeGreaterThan(0.001);
  await page.clock.fastForward('00:31');
  await expect(place('off')).toBeChecked();
  await expect(playKey(page)).toHaveClass(/depth-stop/);
  await silent(page);
  await playKey(page).click();
  await expect.poll(loudest, { message: 'the next tune plays at full loudness' }).toBeGreaterThan(full * 0.8);
});

test('a dropped file far too large for a SID tune is refused', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    const data = new DataTransfer(), bytes = new Uint8Array(1024 * 1024 + 1);
    bytes.set([0x50, 0x53, 0x49, 0x44]);
    data.items.add(new File([bytes], 'Huge.sid'));
    document.body.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }));
  });
  await expect(page.getByText('too large to be a SID tune')).toBeAttached();
});

// On `base`, because every refusal is an error in the page, and those fail the other tests.
base('the page carries a policy that keeps foreign scripts and addresses out', async ({ page }) => {
  await open(page);
  expect(await page.evaluate(() => {
    const script = document.createElement('script');
    script.textContent = 'window.__foreign = true'; document.head.append(script);
    return window.__foreign;
  })).toBeUndefined();
  const blocked = page.evaluate(() => new Promise(done => {
    document.addEventListener('securitypolicyviolation', e => { if (e.blockedURI.includes('elsewhere')) done(e.effectiveDirective); });
    fetch('https://elsewhere.example/').catch(() => {});
  }));
  expect(await blocked).toBe('connect-src');
});

// Notes each stroke of the second needle (the blue-green one) as the meter draws it: how strong it is and where its tip lands.
const watchNeedle = () => {
  const { lineTo, stroke } = CanvasRenderingContext2D.prototype;
  CanvasRenderingContext2D.prototype.lineTo = function (x, y) { this.tip = x / this.canvas.width; return lineTo.call(this, x, y); };
  CanvasRenderingContext2D.prototype.stroke = function (...path) {
    if (this.canvas.matches('.vu') && this.strokeStyle === '#6ee3e7') this.canvas.second = { strength: this.globalAlpha, tip: this.tip };
    return stroke.apply(this, path);
  };
};
const secondNeedles = (page) => page.evaluate(() => [...document.querySelectorAll('canvas.vu')].map(c => c.second ?? null));

test.describe('second needle', () => {
  for (const chips of [1, 2]) test.describe(`${chips} chip`, () => {
    test.use({ chips });
    test(chips === 1 ? 'is drawn dim and stays at rest on a one-chip tune' : 'brightens and rises on a two-chip tune', async ({ page }) => {
      await page.addInitScript(watchNeedle);
      await open(page, link(COMMANDO));
      await expect(playKey(page)).toBeEnabled();
      // The needles swing once when the power comes on, for longer on a busy machine: rest is when they lie against the stop pin again.
      await page.waitForTimeout(1500);
      await expect.poll(() => page.locator('canvas.vu').first().evaluate(c => Math.max(c.dataset.level, c.dataset.level2)), { message: 'back at the pin' }).toBeLessThanOrEqual(-.054);
      const rest = await secondNeedles(page);
      expect(rest.length).toBe(4);
      expect(rest[3], 'the output meter has one needle').toBeNull();
      for (const needle of rest.slice(0, 3)) expect(needle.strength, 'every voice meter has the second needle, dim').toBeCloseTo(.3, 1);
      await playKey(page).click();
      await sounds(page);
      const now = async () => (await secondNeedles(page))[0];
      if (chips === 2) {
        await expect.poll(async () => (await now()).strength, { message: 'lit' }).toBeGreaterThan(.95);
        await expect.poll(async () => (await now()).tip - rest[0].tip, { message: 'risen' }).toBeGreaterThan(.08);
      } else {
        await page.waitForTimeout(1500);
        expect((await now()).strength).toBeCloseTo(.3, 1);
        // The lamp is on, so the needle leaves its stop pin for the zero just above it, and no further.
        expect((await now()).tip - rest[0].tip).toBeLessThan(.06);
      }
    });
  });
});

// Notes where the first needle stands at each picture, and how long it takes to sink nine tenths of the way to its stop pin.
const sinking = (page, press) => page.evaluate(async selector => {
  const meter = document.querySelector('canvas.vu'), at = () => Number(meter.dataset.level);
  while (at() < .2) await new Promise(requestAnimationFrame);
  const from = at(), start = performance.now();
  document.querySelector(selector).click();
  while (at() > -.055 + (from + .055) * .1) await new Promise(requestAnimationFrame);
  return performance.now() - start;
}, press);

test('the needles sink slowly when the power goes, and come to rest on the pin', async ({ page }) => {
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await sounds(page);
  const pinned = () => expect.poll(() => page.locator('canvas.vu').first().evaluate(c => Number(c.dataset.level)), { message: 'on the pin' }).toBeLessThanOrEqual(-.054);
  expect(await sinking(page, '[aria-label="Stop immediately"]'), 'milliseconds after a stop').toBeGreaterThan(900);
  await pinned();
  await playKey(page).click();
  await sounds(page);
  expect(await sinking(page, '.vu-unit button'), 'milliseconds after a mute').toBeGreaterThan(900);
  await pinned();
});

const STIL = ['# SID Tune Information List', '', '/MUSICIANS/H/Hubbard_Rob/Commando.sid', 'COMMENT: Written by J\xfcrgen in', '         one night.', '(#1)', '  TITLE: The Test March', '(#2)', '  TITLE: Another March', ''].join('\r\n');
const serveStil = async (page, answer) => {
  const calls = [];
  await page.route('https://hvsc.c64.org/**', r => { calls.push(r.request().url()); return answer(r, calls.length); });
  return calls;
};
const stilAnswer = { body: Buffer.from(STIL, 'latin1'), contentType: 'text/plain;charset=ISO-8859-1', headers: { 'access-control-allow-origin': '*' } };
const notesSlip = (page) => page.getByRole('dialog', { name: 'Liner notes' });

test('the liner notes tell of the playing tune, are fetched only when opened, and are kept for the next visit', async ({ page }) => {
  const calls = await serveStil(page, r => r.fulfill(stilAnswer));
  await open(page, link(COMMANDO));
  await expect(playKey(page)).toBeEnabled();
  expect(calls).toHaveLength(0);
  await page.keyboard.press('n');
  const slip = notesSlip(page);
  await expect(slip).toContainText('Written by Jürgen in one night.');
  await expect(slip).toContainText('PAL, 6581');
  await expect(slip.locator('[aria-current]')).toContainText('The Test March');
  await expect(slip.locator('[aria-current]')).not.toContainText('Another March');
  await page.keyboard.press('Escape');
  await expect(slip).toHaveCount(0);
  await page.reload();
  await expect(playKey(page)).toBeEnabled();
  await page.keyboard.press('n');
  await expect(slip).toContainText('The Test March');
  expect(calls).toHaveLength(1);
});

test('when the notes cannot be fetched the slip says so, and opening it again retries', async ({ page }) => {
  await serveStil(page, (r, n) => n === 1 ? r.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' } }) : r.fulfill(stilAnswer));
  await open(page, link(COMMANDO));
  await expect(playKey(page)).toBeEnabled();
  await page.keyboard.press('n');
  await expect(notesSlip(page)).toContainText('could not be fetched');
  await page.keyboard.press('n');
  await expect(notesSlip(page)).toHaveCount(0);
  await page.keyboard.press('n');
  await expect(notesSlip(page)).toContainText('The Test March');
});

test('a SID file dropped on the page plays, and does not pass for the catalog tune before it', async ({ page }) => {
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await plays(page, COMMANDO);
  const pitch = 0x3800;
  await page.evaluate(bytes => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], 'Mine.sid'));
    for (const type of ['dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }));
  }, [...tone({ name: 'MY OWN TUNE', pitch })]);
  await expect.poll(async () => Math.abs(await note(page) - hertz(pitch)), { timeout: 15_000 }).toBeLessThan(18);
  await expect(playKey(page)).toHaveClass(/depth-play/);
  await page.keyboard.press('n');
  await expect(notesSlip(page)).toContainText('MY OWN TUNE');
  await expect(notesSlip(page)).toContainText('not from the HVSC catalog');
});

test.describe('the hidden prompt', () => {
  const prompt = (page) => page.getByLabel('Scroller message');
  test('a press on the name on the doors moves the doors and nothing else', async ({ page }) => {
    await open(page);
    const plate = page.locator('.base-plate'), track = page.locator('.speaker-track');
    // The name can be read when the doors meet in the middle.
    if (/plate-mono/.test(await plate.getAttribute('class'))) await page.getByLabel('Stereo enhance').click();
    await expect(track).toHaveAttribute('data-rest', 'on');
    await page.locator('.speaker-door.left .door-badge').click();
    await expect(track).toHaveAttribute('data-rest', 'off');
    await expect(prompt(page)).toHaveCount(0);
  });
  for (const [size, viewport] of [['desktop', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]])
    test(`the loose screw of the case opens it, ${size}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await open(page);
      if (size === 'phone') { await page.locator('.base-nameplate').click(); await expect(prompt(page)).toHaveCount(0); }
      await page.locator('.loose-screw').click();
      await expect(prompt(page)).toBeFocused();
    });
});

// The part of React's record of an element that is new each time the component around it is drawn.
const drawnProps = () => { const screw = document.querySelector('.loose-screw'); return screw[Object.keys(screw).find(k => k.startsWith('__reactProps'))]; };
for (const [finish, time] of [['c64', '.datassette-counter .dc-strip b:nth-child(2)'], ['proto', '.title-time .segment-text']])
  test(`the time and the seek bar move without drawing the whole case again, ${finish} finish`, async ({ page }) => {
    // Level match draws the case each time it moves the gain by half a decibel, and it does so for a while after the burst a tune starts with.
    await page.addInitScript(f => { localStorage.setItem('chipblaster.finish', f); localStorage.setItem('chipblaster.leveler', 'off'); }, finish);
    // The search for the loop of the tune draws the case once, when its worker answers.
    await page.addInitScript(() => {
      window.Worker = class extends Worker { constructor(...how) { super(...how); this.addEventListener('message', e => { if (e.data && 'loop' in e.data) window.__searched = true; }); } };
    });
    await open(page, link(COMMANDO));
    await playKey(page).click();
    await sounds(page);
    await page.waitForFunction(() => window.__searched);
    await page.waitForTimeout(500);
    const shown = () => page.locator(time).evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? e.textContent).join(''));
    const bar = page.getByLabel('Tape position'), was = await shown(), at = Number(await bar.inputValue());
    await page.evaluate(`window.__before = (${drawnProps})()`);
    await expect.poll(async () => Number(await bar.inputValue())).toBeGreaterThan(at + 1);
    expect(await shown()).not.toBe(was);
    expect(await page.evaluate(`window.__before === (${drawnProps})()`), 'the case was drawn again').toBe(true);
  });

test('the page asks for no pictures while nothing on it moves', async ({ page }) => {
  await page.addInitScript(() => {
    const ask = window.requestAnimationFrame;
    window.__asked = 0;
    window.requestAnimationFrame = f => { window.__asked++; return ask.call(window, f); };
  });
  const asked = async () => { await page.evaluate(() => { window.__asked = 0; }); await page.waitForTimeout(1000); return page.evaluate(() => window.__asked); };
  await open(page, link(COMMANDO));
  await playKey(page).click();
  await sounds(page);
  expect(await asked(), 'the meters move while a tune plays').toBeGreaterThan(5);
  // Behind the tune browser the meters, the speakers and the picture are out of sight.
  await browse(page);
  await expect.poll(asked).toBeLessThan(3);
  await page.locator('.catalog-mobile-close').click();
  await expect.poll(asked).toBeGreaterThan(5);
  await page.getByLabel('Stop immediately').click();
  await page.locator('.handle-toggle').click();
  await expect.poll(asked, { timeout: 15_000 }).toBeLessThan(3);
});

for (const [by, quiet] of [['the end of the fade', false], ['the clock', true]])
  test(`the playlist moves on at the end of a tune, told by ${by}`, async ({ page }) => {
    // The audio thread reports the end of the fade; with that report held back the clock has to notice.
    if (quiet) await page.addInitScript(() => {
      const on = Object.getOwnPropertyDescriptor(MessagePort.prototype, 'onmessage');
      Object.defineProperty(MessagePort.prototype, 'onmessage', { ...on, set(f) { on.set.call(this, f && (e => { if (e.data?.type !== 'fadeEnd') f.call(this, e); })); } });
    });
    await open(page);
    await browse(page);
    // The second of these lasts six seconds; it goes in front of the first.
    for (const words of ['hubbard commando', 'el diego hubbard']) {
      await page.locator('#sid-catalog input').first().fill(words);
      const row = page.locator('.hvsc-list .hvsc-row');
      await expect(row).toHaveCount(1);
      await row.click();
      await page.getByLabel('Add the selected tune to the queue').click();
    }
    await page.getByRole('switch', { name: 'Playlist mode' }).click();
    const list = page.locator('.playlist-rows');
    await expect(list.locator('.dir-row')).toHaveCount(2);
    await list.locator('.dir-row').first().dblclick();
    await expect(list.locator('li.current')).toHaveCount(1);
    await expect(list.locator('li.upcoming')).toHaveCount(1);
    await expect(list.locator('li.upcoming')).toHaveCount(0, { timeout: 20_000 });
    await expect(list.locator('li.current')).toContainText('Commando');
    await expect(playKey(page)).toHaveClass(/depth-play/);
  });
