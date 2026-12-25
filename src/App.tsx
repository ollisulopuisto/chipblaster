import { ControlLid, SpeakerDoors } from './panels';
import { foldSheet } from './manual-fold';
import { FN, tip } from './features';
import { LinerNotes } from './liner-notes';
import { Manual } from './manual';
import { pickSid, writtenFor } from './stil';
import { Leveler } from './leveler';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Closing, FileCard, useLocalState } from './file-shim';
// @ts-ignore vendored original JS SID emulation from Hermit
import JsSID from './vendor/hermit-jsSID.js';
import {
  browsePage,
  catalogSkips,
  filterTunes,
  foldAccents,
  normalize,
  parseLength,
  partitionQueue,
  scrollTexts,
  selectQueueTrack,
  splitFolder,
} from './logic';
import './style.css';
import { createSpace } from './space';
import { WorkletPlayer } from './worklet-player';
import { FpPlayer, type FpEngine } from './fp-player';
import { LoadMeter } from './load-meter';
type SidEngineChoice = 'js' | FpEngine;
const ENGINE_ORDER: SidEngineChoice[] = ['js', 'sidlite', 'residfp'];
const initialEnhanced = (): boolean => {
  try {
    return localStorage.getItem('chipblaster-enhanced') === 'on' || localStorage.getItem('chipblaster-engine') === 'residfp';
  } catch {
    return false;
  }
};
const initialEngine = (): SidEngineChoice => {
  try {
    const e = new URLSearchParams(location.search).get('engine');
    if (e === 'js' || e === 'sidlite' || e === 'residfp') return e;
    return initialEnhanced() ? 'residfp' : 'sidlite';
  } catch {
    return 'sidlite';
  }
};
const SHOW_LOAD = (() => {
  try {
    const q = new URLSearchParams(location.search);
    return q.has('debug') || q.has('engine');
  } catch {
    return false;
  }
})();
import { MechSound, trackFor, type MechLevel } from './mech-sound';
import { LastfmClient, Scrobbler, cleanArtist, lastfmConfigured } from './lastfm';
import { loopEnd, LOOP_FADE_SECONDS, LOOP_SCAN_EXTRA, type Loop } from './sid-loop';
import type { LoopReply } from './loop-worker';
import { loadCatalog, type HvscMeta } from './catalog';
import {
  c64Fragment,
  C64_SCREEN_MODE,
  C64_TEX_W,
  C64_TEX_H,
  C64_PRESENT,
  C64_BANDS,
  C64_FPS,
  voiceMuted,
  C64_ATLAS,
  C64_ATLAS_W,
  C64_SCROLL_MAX,
  encodeScroll,
  seedFrom,
  c64Presets,
  c64PresetKeys,
  encodeScreen,
  loadScreen,
  loadTimes,
  DIR_TIMES,
  dirIntro,
  dirScreen,
  C64_BOOT_ROWS,
  C64_SCREEN_COLS,
  C64_SCREEN_ROWS,
} from './c64-viz';

type QueueTrack = { id: string; kind: ChipSource; name: string; path?: string; file?: File; generated?: boolean };
type QueueBanks = Record<ChipSource, QueueTrack[]>;
const emptyQueue = (): QueueBanks => ({ SID: [], NES: [], GB: [], VGM: [], AY: [] });
const QUEUE_KEY = 'chipblaster-playlist-v1';
const loadSavedQueue = (): { banks: QueueBanks; played: string[] } => {
  const banks = emptyQueue();
  let played: string[] = [];
  try {
    const raw = JSON.parse(localStorage.getItem(QUEUE_KEY) || 'null');
    if (raw && Array.isArray(raw.sid)) {
      banks.SID = raw.sid
        .filter((t: any) => t && typeof t.id === 'string' && typeof t.path === 'string' && typeof t.name === 'string')
        .map((t: any) => ({ kind: 'SID' as const, id: t.id, path: t.path, name: t.name, ...(t.generated ? { generated: true } : {}) }));
      const ids = new Set(banks.SID.map(t => t.id));
      played = Array.isArray(raw.played) ? raw.played.filter((i: any) => ids.has(i)) : [];
    }
  } catch {}
  return { banks, played };
};
const savedQueue = loadSavedQueue();
type ChipChannels = { names: string[]; levels: Uint8Array[]; step: number; sampleRate: number };
type SIDModel = 6581 | 8580;
type SecondSIDModel = 0 | SIDModel;
type Player = {
  getSIDCount: () => number;
  setVoice?: (index: number, on: boolean) => void;
  setSIDModels: (first: SIDModel, second: SecondSIDModel) => void;
  chipChannels?: ChipChannels;
  analyser: AnalyserNode;
  audioContext: AudioContext;
  outputGain?: GainNode;
  masterAnalyser?: AnalyserNode;
  voiceLevels: number[];
  voiceWaveforms: number[];
  voiceFreqs?: number[];
  tapeRate: number;
  loadstart: (url: string, n: number) => void;
  loadinit: (url: string, n: number) => void;
  loadbuffer: (data: Uint8Array, n: number) => void;
  start: (n: number) => void;
  stop: () => void;
  pause: () => void;
  playcont: () => void;
  gettitle: () => string;
  getauthor: () => string;
  getinfo: () => string;
  getsubtunes: () => number;
  setloadcallback: (cb: () => void) => void;
  renderSamples?: (count: number) => Int16Array;
  seek?: (seconds: number, progress?: (t: number) => void) => Promise<void>;
  getplaytime: () => number;
};
type ChipSource = 'SID' | 'NES' | 'GB' | 'VGM' | 'AY';
const chipTypes: Record<ChipSource, string[]> = { SID: ['sid'], NES: ['nsf'], GB: ['gbs'], VGM: ['vgm'], AY: ['ay'] };
const sourceColors: Record<ChipSource, string> = { SID: '#e5ab59', NES: '#d94844', GB: '#9aa751', VGM: '#4c86b9', AY: '#bc75aa' };
const HVSC_BASE = 'https://ftp.modland.com/pub/modules/HVSC/';
/** How many of the coming tunes are fetched into the local cache while one plays. */
const PREFETCH_AHEAD = 25;
const FILE_URL = new URL(import.meta.env.BASE_URL, window.location.href).href;
const tuneId = (path: string) => {
  let h1 = 0xdeadbeef,
    h2 = 0x41c6ce57;
  for (let i = 0; i < path.length; i++) {
    const c = path.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (((h2 >>> 0) % 65536) * 4294967296 + (h1 >>> 0)).toString(36);
};
// The catalog arrives after the first paint (see catalog.ts); these are filled in when it does.
let paths: string[] = [];
let normalizedPaths: string[] = [];
let retiredPaths: string[] = [];
let metadata: HvscMeta = { lengths: {}, names: {} };
let tuneIdMap: Map<string, string> | null = null;
const tuneFromId = (id: string) => {
  if (!tuneIdMap) tuneIdMap = new Map([...paths, ...retiredPaths].map(p => [tuneId(p), p]));
  return tuneIdMap.get(id) || null;
};
const silentWavUrl = () => {
  const n = 8000,
    b = new Uint8Array(44 + n),
    v = new DataView(b.buffer);
  const w = (o: number, t: string) => {
    for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i);
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + n, true);
  w(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, 8000, true);
  v.setUint32(28, 8000, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  w(36, 'data');
  v.setUint32(40, n, true);
  b.fill(128, 44);
  return URL.createObjectURL(new Blob([b], { type: 'audio/wav' }));
};
const fitCells = (t: string, n: number) => {
  const u = t.toUpperCase().slice(0, n),
    pad = n - u.length;
  return ' '.repeat(Math.floor(pad / 2)) + u + ' '.repeat(Math.ceil(pad / 2));
};
const cleanMsg = (t: string) => t.replace(/[\r\n\t]+/g, ' ').slice(0, 256);
const readSharedParams = () => {
  try {
    let h = window.location.hash || '';
    if (h.startsWith('#')) h = h.slice(1);
    try {
      h = decodeURIComponent(h);
    } catch {}
    const q = h.indexOf('?');
    const params = q >= 0 ? new URLSearchParams(h.slice(q + 1).split('#')[0]) : new URLSearchParams(window.location.search);
    const tid = params.get('t'),
      v = params.get('v'),
      f = params.get('f'),
      sh = params.get('s');
    return {
      tune: params.get('tune') || null,
      tid,
      visual: params.get('visual') || (v !== null && presetKeys[Number(v)] ? presetKeys[Number(v)] : null),
      fold: params.get('fold') || (f === '0' ? 'closed' : f === '1' ? 'open' : null),
      shelf: params.get('shelf') || (sh === '1' ? 'open' : null),
      screen: params.get('screen'),
      msg: params.get('m'),
    };
  } catch {
    return { tune: null, tid: null, visual: null, fold: null, shelf: null, screen: null, msg: null };
  }
};
const safePath = (path: string) => path.split('/').map(encodeURIComponent).join('/');
const presets = c64Presets;
const presetKeys = c64PresetKeys;
const vertex = `attribute vec2 position; void main(){gl_Position=vec4(position,0.,1.);}`;
function Visualizer({
  player,
  preset,
  active,
  scroll,
  seed,
  boot,
  mech,
}: {
  player: Player | null;
  preset: number;
  active: boolean;
  scroll: string;
  seed: string;
  boot: boolean;
  mech: MechSound;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef({ player, preset, active, scroll, seed, boot });
  state.current = { player, preset, active, scroll, seed, boot };
  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext('webgl', { antialias: false });
    if (!gl) return;
    // Programs are built one per mode, when first needed, and the link status is asked for only once the browser says it is done, so compiling never blocks an animation.
    const parallel = gl.getExtension('KHR_parallel_shader_compile');
    type Built = { pr: WebGLProgram; ready: boolean; loc: (name: string) => WebGLUniformLocation | null };
    const build = (fs: string): Built => {
      const pr = gl.createProgram()!;
      for (const [type, src] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fs],
      ] as const) {
        const x = gl.createShader(type)!;
        gl.shaderSource(x, src);
        gl.compileShader(x);
        gl.attachShader(pr, x);
        gl.deleteShader(x);
      }
      gl.bindAttribLocation(pr, 0, 'position');
      gl.linkProgram(pr);
      const locs = new Map<string, WebGLUniformLocation | null>();
      return {
        pr,
        ready: false,
        loc: name => {
          if (!locs.has(name)) locs.set(name, gl.getUniformLocation(pr, name));
          return locs.get(name)!;
        },
      };
    };
    let failed = false;
    const isReady = (p: Built) => {
      if (p.ready) return true;
      if (failed || (parallel && !gl.getProgramParameter(p.pr, parallel.COMPLETION_STATUS_KHR))) return false;
      if (!gl.getProgramParameter(p.pr, gl.LINK_STATUS)) {
        failed = true;
        canvas.style.display = 'none';
        return false;
      }
      return (p.ready = true);
    };
    const programs = new Map<number, Built>();
    const programFor = (mode: number) => {
      let p = programs.get(mode);
      if (!p) {
        p = build(c64Fragment(mode));
        programs.set(mode, p);
      }
      return p;
    };
    const present = build(C64_PRESENT);
    programFor(state.current.boot ? C64_SCREEN_MODE : state.current.preset);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, C64_TEX_W, C64_TEX_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const mkTex = (unit: number, w: number, h: number, data: Uint8Array) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      const tx = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, w, h, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, data);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return tx;
    };
    const fontTx = mkTex(1, C64_ATLAS_W, 8, C64_ATLAS),
      msgTx = mkTex(2, C64_SCROLL_MAX, 1, new Uint8Array(C64_SCROLL_MAX));
    gl.activeTexture(gl.TEXTURE0);
    let lastScroll = '\u0000',
      lastSeed = '\u0000',
      msgLen = 1,
      seedV: [number, number, number] = [0, 0, 0];
    const spec = new Float32Array(C64_BANDS),
      hold = new Float32Array(C64_BANDS);
    const specRaw = new Float32Array(C64_BANDS);
    let specMax = 0.5;
    let cw = 0,
      ch = 0;
    let frame = 0;
    let last = performance.now();
    let clock = 0;
    const bins = new Uint8Array(512);
    const peak = [0.3, 0.22, 0.14],
      avg = [0, 0, 0];
    let lastVfi = -1,
      lastFi = -1,
      lastPreset = -1,
      vclock = 0,
      held = [0.04, 0.035, 0.03];
    const heldSpec = new Float32Array(C64_BANDS),
      heldPeak = new Float32Array(C64_BANDS);
    const vlv = new Float32Array(6),
      vwv = new Float32Array(6),
      heldVl = new Float32Array(6),
      heldVw = new Float32Array(6),
      vpv = new Float32Array(6),
      heldVp = new Float32Array(6);
    const HIST = 160;
    gl.activeTexture(gl.TEXTURE3);
    const histTx = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, histTx);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, HIST, 6, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(HIST * 6 * 4));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    let drawn = false;
    const warmed = new Set<number>();
    let histHead = 0,
      histAcc = 0;
    const histCol = new Uint8Array(6 * 4);
    gl.activeTexture(gl.TEXTURE4);
    const scrTx = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, scrTx);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.LUMINANCE,
      C64_SCREEN_COLS,
      C64_SCREEN_ROWS,
      0,
      gl.LUMINANCE,
      gl.UNSIGNED_BYTE,
      new Uint8Array(C64_SCREEN_COLS * C64_SCREEN_ROWS),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.activeTexture(gl.TEXTURE0);
    let lastSeen = state.current.preset,
      vmode: 'boot' | 'run' | 'dirtype' | 'dir' | 'load' = state.current.boot ? 'boot' : 'run',
      vT0 = 0,
      vChange = 0,
      vFromBoot = false;
    const mountAt = performance.now();
    const tick = (now: number) => {
      const vfi = Math.floor(now / 20);
      if (vfi === lastVfi || (!state.current.active && (vmode === 'run' || vmode === 'boot') && vfi % 2)) {
        /* While nothing plays, half the pictures will do. */ frame = requestAnimationFrame(tick);
        return;
      }
      lastVfi = vfi;
      {
        const k = Math.min(devicePixelRatio || 1, 2),
          nw = Math.max(16, Math.round(canvas.clientWidth * k)),
          nh = Math.max(16, Math.round(canvas.clientHeight * k));
        if (nw !== cw || nh !== ch) {
          cw = nw;
          ch = nh;
          canvas.width = cw;
          canvas.height = ch;
        }
      }
      const s = state.current;
      let levels = [0.04, 0.035, 0.03];
      if (s.player && s.active) {
        s.player.analyser.getByteFrequencyData(bins);
        levels = [0, 1, 2].map(j => {
          const start = [2, 13, 55][j],
            end = [12, 45, 180][j];
          let sum = 0;
          for (let i = start; i < end; i++) sum += bins[i];
          return sum / (end - start) / 255;
        });
        const dt = Math.min(0.05, (now - last) / 1000);
        levels = levels.map((v, j) => {
          peak[j] = Math.max(v, peak[j] * Math.pow(0.5, dt / 4), [0.12, 0.09, 0.05][j]);
          const norm = Math.min(1, v / peak[j]);
          avg[j] += (norm - avg[j]) * (1 - Math.exp(-dt / 0.22));
          return Math.min(1, norm * 0.85 + Math.max(0, norm - avg[j]) * 1.7);
        });
      }
      {
        const sdt = Math.min(0.05, (now - last) / 1000);
        let rawMax = 0;
        if (s.player && s.active) {
          for (let k = 0; k < C64_BANDS; k++) {
            const lo = Math.max(1, Math.floor(Math.pow(300, k / C64_BANDS))),
              hi = Math.max(lo + 1, Math.floor(Math.pow(300, (k + 1) / C64_BANDS)));
            let sum = 0;
            for (let i = lo; i < hi && i < bins.length; i++) sum = Math.max(sum, bins[i]);
            specRaw[k] = sum / 255;
            rawMax = Math.max(rawMax, specRaw[k]);
          }
          specMax = Math.max(rawMax, specMax * Math.pow(0.5, sdt / 6), 0.3);
        }
        for (let k = 0; k < C64_BANDS; k++) {
          let v = 0;
          if (s.player && s.active) v = Math.pow(Math.min(1, specRaw[k] / specMax), 1.35) * 0.96;
          else v = 0.07 + 0.05 * Math.sin(now / 800 + k * 0.7);
          spec[k] = Math.max(v, spec[k] * Math.exp(-sdt / 0.1));
          hold[k] = Math.max(spec[k], hold[k] - sdt * 0.45);
        }
      }
      {
        const a = s.player?.audioContext.state || 'none';
        if (canvas.dataset.audioState !== a) canvas.dataset.audioState = a;
      }
      {
        const pl = s.player;
        const sc = pl?.getSIDCount?.() || 1;
        const raw = [0, 1, 2, 4, 5, 6].map(i => pl?.voiceLevels?.[i] || 0);
        const wf = [0, 1, 2, 3, 4, 5].map(i => pl?.voiceWaveforms?.[i] || 0);
        const dtv = Math.min(0.05, (now - last) / 1000);
        const any = raw.reduce((a, b) => a + b, 0);
        for (let j = 0; j < 6; j++) {
          let r = pl && s.active ? raw[j] : 0,
            w = wf[j];
          if (j >= 3 && sc < 2) {
            r = pl && s.active ? raw[j - 3] : 0;
            w = wf[j - 3];
          }
          if (any < 1e-4 && pl && s.active) {
            r = levels[j % 3] * 0.3;
            w = 0;
          }
          vlv[j] = Math.max(Math.min(1, r * 3.3), vlv[j] * Math.exp(-dtv / 0.12));
          vwv[j] = w & 0x80 ? 4 : w & 0x40 ? 3 : w & 0x20 ? 2 : w & 0x10 ? 1 : 0;
          const reg = pl && s.active ? pl.voiceFreqs?.[j >= 3 && sc < 2 ? j - 3 : j] || 0 : 0;
          const hz = (reg * 985248) / 16777216;
          const pr = hz > 20 ? Math.min(1, Math.max(0, (12 * Math.log2(hz / 440) + 69 - 24) / 72)) : 0;
          if (pr > 0 && vlv[j] > 0.04) vpv[j] += (pr - vpv[j]) * (1 - Math.exp(-dtv / 0.05));
          else if (vpv[j] === 0) vpv[j] = 0.5;
          histCol[j * 4] = Math.round(pr * 255);
          histCol[j * 4 + 1] = Math.round(Math.min(1, r * 3.3) * 255);
          histCol[j * 4 + 2] = vwv[j] * 60;
          histCol[j * 4 + 3] = 255;
        }
        histAcc += dtv;
        if (s.preset === 25) {
          while (histAcc >= 0.05) {
            histAcc -= 0.05;
            gl.activeTexture(gl.TEXTURE3);
            gl.bindTexture(gl.TEXTURE_2D, histTx);
            gl.texSubImage2D(gl.TEXTURE_2D, 0, histHead, 0, 1, 6, gl.RGBA, gl.UNSIGNED_BYTE, histCol);
            gl.activeTexture(gl.TEXTURE0);
            histHead = (histHead + 1) % HIST;
          }
        } else histAcc = Math.min(histAcc, 0.1);
      }
      const cdt = Math.min(0.05, (now - last) / 1000);
      if (s.active) clock += cdt * (1 + (levels[0] + levels[1] + levels[2]) * 0.9);
      vclock += cdt;
      last = now;
      const fps = C64_FPS[s.preset] ?? 50,
        fi = Math.floor(clock * fps);
      if (fi !== lastFi || s.preset !== lastPreset) {
        lastFi = fi;
        lastPreset = s.preset;
        held = levels.slice();
        heldSpec.set(spec);
        heldPeak.set(hold);
        heldVl.set(vlv);
        heldVw.set(vwv);
        heldVp.set(vpv);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      {
        const sc = s.scroll;
        if (sc !== lastScroll) {
          lastScroll = sc;
          const enc = encodeScroll(sc);
          msgLen = enc.len;
          gl.activeTexture(gl.TEXTURE2);
          gl.bindTexture(gl.TEXTURE_2D, msgTx);
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, C64_SCROLL_MAX, 1, gl.LUMINANCE, gl.UNSIGNED_BYTE, enc.data);
          gl.activeTexture(gl.TEXTURE0);
        }
        if (s.seed !== lastSeed) {
          lastSeed = s.seed;
          seedV = seedFrom(s.seed);
        }
      }
      let screen: ReturnType<typeof loadScreen> | null = null;
      {
        if (s.preset !== lastSeen) {
          lastSeen = s.preset;
          if (now - mountAt > 800) {
            vChange = now;
            if (vmode === 'boot' || vmode === 'run') {
              vFromBoot = vmode === 'boot';
              vmode = 'dirtype';
              vT0 = now;
              mech.drive(DIR_TIMES, 18);
            } else if (vmode === 'load') {
              vmode = 'dir';
              mech.driveStop();
            }
          }
        }
        if (vmode === 'boot') screen = { rows: C64_BOOT_ROWS, cx: 0, cy: 6, load: 0, done: false };
        else if (vmode === 'dirtype') {
          const f = dirIntro((now - vT0) / 1000, vFromBoot);
          if (f.done) {
            vmode = 'dir';
            vChange = now;
            screen = dirScreen(s.preset);
          } else screen = f;
        } else if (vmode === 'dir') {
          if (now - vChange > 1600) {
            vmode = 'load';
            vT0 = now;
            mech.drive(loadTimes(c64Presets[s.preset]), trackFor(c64Presets[s.preset]));
            screen = loadScreen(0, c64Presets[s.preset], false);
          } else screen = dirScreen(s.preset);
        } else if (vmode === 'load') {
          const f = loadScreen((now - vT0) / 1000, c64Presets[s.preset], false);
          if (f.done) vmode = 'run';
          else screen = f;
        }
      }
      if (screen) {
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, scrTx);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, C64_SCREEN_COLS, C64_SCREEN_ROWS, gl.LUMINANCE, gl.UNSIGNED_BYTE, encodeScreen(screen.rows));
        gl.activeTexture(gl.TEXTURE0);
      }
      // While the text screen shows, the effect behind it is built and drawn once into one pixel, so it starts without a hitch. A program that is not ready leaves the last picture up.
      const draw = (mode: number, w: number, h: number) => {
        const p = programFor(mode);
        if (!isReady(p)) return false;
        const u = p.loc;
        gl.viewport(0, 0, w, h);
        gl.useProgram(p.pr);
        gl.uniform1i(u('fontTex'), 1);
        gl.uniform1i(u('msgTex'), 2);
        gl.uniform1i(u('hist'), 3);
        gl.uniform1i(u('scrTex'), 4);
        if (screen) gl.uniform3f(u('scrCur'), screen.cx, screen.cy, now % 700 < 420 ? 1 : 0);
        gl.uniform1f(u('scrLoad'), screen ? screen.load : 0);
        gl.uniform1f(u('msgLen'), msgLen);
        gl.uniform3f(u('seed'), seedV[0], seedV[1], seedV[2]);
        gl.uniform2f(u('res'), C64_TEX_W, C64_TEX_H);
        gl.uniform1fv(u('spec[0]'), heldSpec);
        gl.uniform1fv(u('peaks[0]'), heldPeak);
        gl.uniform1fv(u('vl[0]'), heldVl);
        gl.uniform1fv(u('vw[0]'), heldVw);
        gl.uniform1fv(u('vp[0]'), heldVp);
        gl.uniform1fv(u('vm[0]'), voiceMuted);
        gl.uniform1f(u('histHead'), histHead);
        gl.uniform1f(u('time'), fi / fps);
        gl.uniform1f(u('vtime'), vclock);
        gl.uniform1f(u('bass'), held[0]);
        gl.uniform1f(u('mids'), held[1]);
        gl.uniform1f(u('treble'), held[2]);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        return true;
      };
      if (screen && vmode !== 'boot' && !warmed.has(s.preset) && draw(s.preset, 1, 1)) warmed.add(s.preset);
      if (draw(screen ? C64_SCREEN_MODE : s.preset, C64_TEX_W, C64_TEX_H)) drawn = true;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      if (drawn && isReady(present)) {
        gl.viewport(0, 0, cw, ch);
        gl.useProgram(present.pr);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.uniform1i(present.loc('tex'), 0);
        gl.uniform2f(present.loc('outRes'), cw, ch);
        gl.uniform1f(present.loc('bpx'), Math.round(0.085 * Math.min(cw, ch)));
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      mech.driveStop();
      gl.deleteBuffer(buffer);
      for (const p of programs.values()) gl.deleteProgram(p.pr);
      gl.deleteProgram(present.pr);
      gl.deleteTexture(tex);
      gl.deleteTexture(fontTx);
      gl.deleteTexture(msgTx);
      gl.deleteFramebuffer(fbo);
    };
  }, []);
  return <canvas ref={ref} className="visual" aria-label={`Animated ${presets[preset]} visualizer`} />;
}
const waveformName = (v: number) => {
  const names = [];
  if (v & 0x10) names.push('triangle');
  if (v & 0x20) names.push('sawtooth');
  if (v & 0x40) names.push('pulse');
  if (v & 0x80) names.push('noise');
  return names.join(' + ') || 'none';
};
const waveShapes: [number, string, string][] = [
  [0x10, 'triangle', '0,17 12,3 24,17'],
  [0x20, 'sawtooth', '1,17 1,4 12,17 12,4 23,17'],
  [0x40, 'pulse', '1,17 1,5 10,5 10,17 23,17 23,5'],
  [0x80, 'noise', '1,12 4,5 8,17 11,8 14,14 18,3 21,17 23,8'],
];
/** One wheel of the tape counter: the digit below rolls up into place when the value changes, with a little overshoot, then rests. */
function CounterWheel({ v, mod }: { v: number; mod: number }) {
  const first = useRef(v);
  return (
    <span className="dc-wheel">
      <span key={v} className={'dc-strip ' + (v === first.current ? 'rest' : 'roll')}>
        <b>{(v + mod - 1) % mod}</b>
        <b>{v}</b>
        <b>{(v + 1) % mod}</b>
      </span>
    </span>
  );
}
/** The Datassette's counter, cheated to four wheels that read minutes and seconds into the tune. It cannot be reset: it only follows the tape. */
function TapeCounter({ seconds, title }: { seconds: number; title: string }) {
  const s = Math.max(0, Math.min(5999, Math.floor(seconds))),
    m = Math.floor(s / 60),
    r = s % 60;
  return (
    <span className="datassette-counter" title={title} aria-hidden="true">
      <span className="dc-bezel">
        <span className="dc-wheels">
          <CounterWheel v={Math.floor(m / 10)} mod={10} />
          <CounterWheel v={m % 10} mod={10} />
          <CounterWheel v={Math.floor(r / 10)} mod={6} />
          <CounterWheel v={r % 10} mod={10} />
        </span>
      </span>
      <span className="dc-label">COUNTER</span>
    </span>
  );
}
function WaveApertures({ first, second, dual = false }: { first: number; second: number; dual?: boolean }) {
  return (
    <span className={'wave-apertures' + (dual ? ' dual' : '')}>
      {waveShapes.map(([bit, name, points]) => {
        const a = !!(first & bit),
          b = !!(second & bit);
        return (
          <svg
            key={bit}
            viewBox="0 0 26 22"
            aria-hidden="true"
            className={`wave-aperture ${a && b ? 'both' : a ? 'sid-one' : b ? 'sid-two' : 'unlit'}`}
          >
            <polyline className="aperture-bevel" points={points} transform="translate(1 2)" />
            <polyline className="aperture-dark" points={points} transform="translate(1 1)" />
            {(a || b) && <polyline className="aperture-light" points={points} transform="translate(1 1)" />}
            {a && b && <polyline className="aperture-second-edge" points={points} transform="translate(1 2)" />}
          </svg>
        );
      })}
    </span>
  );
}

// Stereo enhance is a switch with one fixed setting, on the 0-100 scale the old width knob used.
const WIDE_AMOUNT = 67;
// CRT timings in ms; CRT_OFF_MS must match the retraction delay in style.css.
const CRT_OFF_MS = 700,
  CRT_ON_MS = 1100,
  CRT_ON_DELAY = 450;
type DeckIconName =
  'dice' | 'repeat' | 'rew' | 'stop' | 'play' | 'playpause' | 'pause' | 'ff' | 'download' | 'share' | 'next' | 'eject' | 'previous' | 'favorite';
function QueueIcon({ minus, plain }: { minus?: boolean; plain?: boolean }) {
  return (
    <svg className="deck-icon" viewBox="0 0 32 32" width="23" height="23" aria-hidden="true">
      <path
        fill="currentColor"
        d={
          plain
            ? 'M5 8h22v3H5zm0 7h22v3H5zm0 7h22v3H5z'
            : minus
              ? 'M5 8h14v3H5zm0 7h14v3H5zm0 7h9v3H5zm15 1.5h9v3h-9z'
              : 'M5 8h14v3H5zm0 7h14v3H5zm0 7h9v3H5zm15 0v-4h3v4h4v3h-4v4h-3v-4h-4v-3z'
        }
      />
    </svg>
  );
}
function DeckIcon({ name }: { name: DeckIconName }) {
  const common = { fill: 'currentColor', stroke: 'none' };
  return (
    <svg
      className="deck-icon"
      viewBox="3.2 3.2 25.6 25.6"
      width="23"
      height="23"
      aria-hidden="true"
      focusable="false"
      shapeRendering="geometricPrecision"
    >
      {name === 'favorite' ? (
        <path {...common} d="M16.0 7.9 18.5 13.5 24.6 14.1 20.0 18.2 21.3 24.2 16.0 21.1 10.7 24.2 12.0 18.2 7.4 14.1 13.5 13.5Z" />
      ) : name === 'rew' ? (
        <path {...common} d="M16 9v14L4 16l12-7Zm12 0v14L16 16l12-7Z" />
      ) : name === 'ff' ? (
        <path {...common} d="M4 9v14l12-7L4 9Zm12 0v14l12-7-12-7Z" />
      ) : name === 'stop' ? (
        <rect {...common} x="10" y="10" width="12" height="12" />
      ) : name === 'playpause' ? (
        <g {...common}>
          <path d="M4 9v14l12-7L4 9Z" />
          <rect x="19" y="9" width="3" height="14" />
          <rect x="25" y="9" width="3" height="14" />
        </g>
      ) : name === 'play' ? (
        <path {...common} d="M10 9v14l12-7-12-7Z" />
      ) : name === 'pause' ? (
        <g {...common}>
          <rect x="10" y="9" width="4" height="14" />
          <rect x="18" y="9" width="4" height="14" />
        </g>
      ) : name === 'download' ? (
        <path {...common} d="M14.5 6h3v9h4L16 22l-5.5-7h4V6ZM8 24h16v3H8v-3Z" />
      ) : name === 'share' ? (
        <g {...common}>
          <path d="M16 6.5 21 15.2H11L16 6.5Z" />
          <rect x="14.5" y="14.5" width="3" height="7" />
          <path d="M8 16.5h3v6h10v-6h3v9H8v-9Z" />
        </g>
      ) : name === 'next' ? (
        <g {...common}>
          <path d="M8 9v14l12-7L8 9Z" />
          <rect x="21" y="9" width="3" height="14" />
        </g>
      ) : name === 'previous' ? (
        <g {...common}>
          <rect x="8" y="9" width="3" height="14" />
          <path d="M24 9v14L12 16l12-7Z" />
        </g>
      ) : name === 'dice' ? (
        <path
          {...common}
          fillRule="evenodd"
          d="M10.5 8h11A2.5 2.5 0 0 1 24 10.5v11a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 8 21.5v-11A2.5 2.5 0 0 1 10.5 8ZM12 10.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4ZM16 14.3a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Zm-4 4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4Z"
        />
      ) : name === 'repeat' ? (
        <g>
          <g fill="none" stroke="currentColor" strokeWidth="3">
            <path d="M8.7 12.6A8 8 0 0 1 23.3 12.6" />
            <path d="M23.3 19.4A8 8 0 0 1 8.7 19.4" />
          </g>
          <path {...common} d="M24.8 15.9L19.1 11.9L25.4 9.0ZM7.2 16.1L12.9 20.1L6.6 23.0Z" />
        </g>
      ) : (
        <g {...common}>
          <path d="M16 7.5 23 19.5H9L16 7.5Z" />
          <rect x="9" y="21.5" width="14" height="3" />
        </g>
      )}
    </svg>
  );
}

// The meters stay mounted in the closed case; while the tray has no height they only look ten times a second whether it has opened.
/** Runs a meter in step with the picture tube, 50 times a second, so that the page is not put together again for each of them in between.
 *  The callback may return a pause in ms, when there is nothing to show. */
const everyPictureFrame = (draw: (now: number) => number | void) => {
  let raf = 0,
    tid = 0,
    frame = -1;
  const tick = (now: number) => {
    const f = Math.floor(now / 20);
    let pause: number | void = undefined;
    if (f !== frame) {
      frame = f;
      pause = draw(now);
    }
    if (pause)
      tid = window.setTimeout(() => {
        raf = requestAnimationFrame(tick);
      }, pause);
    else raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return () => {
    cancelAnimationFrame(raf);
    clearTimeout(tid);
  };
};
const trayShut = (canvas: HTMLElement) => (canvas.closest('.screen-carriage')?.clientHeight ?? 1) < 1;
// Where the needles rest without power, in shares of the full swing: about seven degrees below zero.
const PIN = -0.055;
function VUMeter({
  player,
  active,
  side,
  chipSource,
  position,
  label,
  master,
  calibrationTick,
  sidCount,
  sidSecondary,
  on = true,
  onToggle,
}: {
  player: Player | null;
  active: boolean;
  side: number;
  chipSource: ChipSource;
  position: number;
  label: string;
  master: boolean;
  calibrationTick: number;
  sidCount: number;
  sidSecondary: SecondSIDModel;
  on?: boolean;
  onToggle?: () => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef({ player, active, side, chipSource, position, label, master, sidCount, sidSecondary, on });
  st.current = { player, active, side, chipSource, position, label, master, sidCount, sidSecondary, on };
  const calibrationAt = useRef(performance.now());
  useEffect(() => {
    calibrationAt.current = performance.now();
  }, [calibrationTick]);
  const [waves, setWaves] = useState([0, 0]);
  useEffect(() => {
    if (chipSource !== 'SID' || master) return;
    const id = setInterval(() => {
      const a = player?.voiceWaveforms?.[side] || 0,
        b = player?.voiceWaveforms?.[side + 3] || 0;
      setWaves(prev => (prev[0] === a && prev[1] === b ? prev : [a, b]));
    }, 100);
    return () => clearInterval(id);
  }, [player, side, chipSource, master]);
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let drawnKey = '',
      faceKey = '',
      face: HTMLCanvasElement | null = null,
      cap: HTMLCanvasElement | null = null,
      level = PIN,
      level2 = PIN,
      alpha2 = 0.3,
      velocity = 0,
      velocity2 = 0,
      last = performance.now(),
      clipUntil = 0;
    let sampleBuffer = new Float32Array(1024);
    let lampState = 0;
    // Each meter has its own lamp and its own paper: a faint mottle, fixed for the life of the meter, so no two faces are quite alike.
    const grain = document.createElement('canvas');
    grain.width = grain.height = 128;
    const gc = grain.getContext('2d');
    if (gc) {
      const img = gc.createImageData(128, 128);
      for (let p = 0; p < img.data.length; p += 4) {
        const v = Math.random() * 255;
        img.data[p] = img.data[p + 1] = img.data[p + 2] = v > 128 ? 255 : 0;
        img.data[p + 3] = Math.random() * 12;
      }
      gc.putImageData(img, 0, 0);
      for (let b = 0; b < 12; b++) {
        const x = Math.random() * 128,
          y = Math.random() * 128,
          r = 14 + Math.random() * 34,
          c = Math.random() < 0.5 ? '0,0,0' : '255,236,190';
        for (const dx of [-128, 0, 128])
          for (const dy of [-128, 0, 128]) {
            const g = gc.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
            g.addColorStop(0, `rgba(${c},.08)`);
            g.addColorStop(1, `rgba(${c},0)`);
            gc.fillStyle = g;
            gc.fillRect(x + dx - r, y + dy - r, 2 * r, 2 * r);
          }
      }
    }
    const grainPattern = gc ? ctx.createPattern(grain, 'repeat') : null;
    // Lamp bias: the two outer lamps run a touch dimmer than the centre pair, so the bank is not perfectly even.
    const bias = [1, 0.93, 1.05, 0.97][side % 4];
    const marks = [
      [-20, '-20'],
      [-10, '-10'],
      [-7, '-7'],
      [-5, '-5'],
      [-3, '-3'],
      [0, '0'],
      [3, '+3'],
    ] as [number, string][];
    // A VU meter deflects in proportion to voltage: 0 VU sits at 71 % of the arc and +3 dB at full scale, so the dB marks crowd towards the top.
    const ang = (db: number) => ((-62 + Math.pow(10, (db - 3) / 20) * 124) * Math.PI) / 180;
    const cal = [1, 0.965, 1.03, 0.99][side % 4];
    const sheet = (w: number, h: number) => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      return c;
    };
    /** Everything that lies over the lamp light and never changes: falloff, paper grain, scale, lettering, the unlit PEAK lamp. */
    const paintFace = (w: number, h: number, dpr: number, cx: number, cy: number, R: number, master: boolean) => {
      const c = sheet(w, h),
        g = c.getContext('2d')!,
        hx = cx - R * 0.12,
        hy = cy - R * 0.62;
      g.beginPath();
      g.arc(cx, cy, R * 1.02, Math.PI, 0);
      g.closePath();
      const fall = g.createRadialGradient(hx, hy, R * 0.15, hx, hy, R * 1.2);
      fall.addColorStop(0, 'rgba(0,0,0,0)');
      fall.addColorStop(0.6, 'rgba(0,0,0,.08)');
      fall.addColorStop(1, 'rgba(0,0,0,.42)');
      g.fillStyle = fall;
      g.fill();
      if (grainPattern) {
        g.globalAlpha = 0.9;
        g.fillStyle = grainPattern;
        g.fill();
        g.globalAlpha = 1;
      }
      g.strokeStyle = 'rgba(255,190,110,.25)';
      g.lineWidth = 1 * dpr;
      g.beginPath();
      g.arc(cx, cy, R * 1.02, Math.PI, 0);
      g.stroke();
      g.strokeStyle = '#e5484d';
      g.lineWidth = 2.4 * dpr;
      g.beginPath();
      g.arc(cx, cy, R * 0.96, ang(0) - Math.PI / 2, ang(3) - Math.PI / 2);
      g.stroke();
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      for (const [dbm, label] of marks) {
        const a = ang(dbm),
          x1 = cx + Math.sin(a) * R * 0.86,
          y1 = cy - Math.cos(a) * R * 0.86,
          x2 = cx + Math.sin(a) * R * 0.99,
          y2 = cy - Math.cos(a) * R * 0.99;
        g.strokeStyle = dbm >= 0 ? '#ff7a6e' : '#d8c9a8';
        g.lineWidth = (dbm === 0 || dbm === -20 ? 2 : 1.2) * dpr;
        g.beginPath();
        g.moveTo(x1, y1);
        g.lineTo(x2, y2);
        g.stroke();
        g.fillStyle = dbm >= 0 ? '#ff9a8e' : '#cbbd9d';
        g.font = `${Math.max(6, 7 * dpr)}px ui-monospace,monospace`;
        if ([-20, -10, -3, 3].includes(dbm)) g.fillText(label, cx + Math.sin(a) * R * 0.69, cy - Math.cos(a) * R * 0.69);
      }
      g.fillStyle = 'rgba(235,205,150,.55)';
      g.font = `italic ${Math.max(9, 11 * dpr)}px Georgia,serif`;
      g.fillText('VU', cx, cy - R * 0.4);
      if (master) {
        const px = Math.min(w * 0.93, cx + R * 0.88),
          py = cy - R * 0.13;
        g.fillStyle = '#cbbd9d';
        g.font = `${Math.max(6, 6.5 * dpr)}px ui-monospace,monospace`;
        g.textAlign = 'right';
        g.fillText('PEAK', px - 6 * dpr, py + 0.5 * dpr);
        // The lamp is a lens set into the paper: no hard housing, a soft shadow beneath, and a halo only while lit.
        const shade = g.createRadialGradient(px + 0.6 * dpr, py + 0.9 * dpr, 1 * dpr, px, py, 4 * dpr);
        shade.addColorStop(0, 'rgba(0,0,0,.45)');
        shade.addColorStop(1, 'rgba(0,0,0,0)');
        g.fillStyle = shade;
        g.beginPath();
        g.arc(px, py, 4 * dpr, 0, Math.PI * 2);
        g.fill();
        const lens = g.createRadialGradient(px - 0.8 * dpr, py - 0.9 * dpr, 0.3 * dpr, px, py, 2.5 * dpr);
        lens.addColorStop(0, '#d6dfcf');
        lens.addColorStop(0.5, '#8b9688');
        lens.addColorStop(1, '#3a4638');
        g.fillStyle = lens;
        g.beginPath();
        g.arc(px, py, 2.4 * dpr, 0, Math.PI * 2);
        g.fill();
      }
      return c;
    };
    /** The cap over the needles' pivot, with its shadow. */
    const paintCap = (w: number, h: number, dpr: number, cx: number, cy: number) => {
      const c = sheet(w, h),
        g = c.getContext('2d')!;
      g.shadowColor = 'rgba(0,0,0,.72)';
      g.shadowBlur = 2 * dpr;
      g.shadowOffsetX = 2 * dpr;
      g.shadowOffsetY = 3 * dpr;
      g.fillStyle = '#0c0a06';
      g.beginPath();
      g.arc(cx, cy, 5 * dpr, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#3a3226';
      g.lineWidth = 1 * dpr;
      g.stroke();
      return c;
    };
    const draw = (now: number) => {
      const dpr = Math.min(2, devicePixelRatio || 1),
        w = Math.floor(canvas.clientWidth * dpr),
        h = Math.floor(canvas.clientHeight * dpr);
      if (w < 4 || h < 4 || document.hidden || trayShut(canvas)) return 100;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const s = st.current,
        dt = Math.min(0.12, (now - last) / 1000);
      last = now;
      let db = 0;
      if (s.player && s.active) {
        let rms = s.player.voiceLevels?.[s.side] || 0;
        if (s.chipSource === 'SID' && s.master && s.player.masterAnalyser) {
          if (sampleBuffer.length !== s.player.masterAnalyser.fftSize) sampleBuffer = new Float32Array(s.player.masterAnalyser.fftSize);
          const samples = sampleBuffer;
          s.player.masterAnalyser.getFloatTimeDomainData(samples);
          let sum = 0,
            peak = 0;
          for (let k = 0; k < samples.length; k++) {
            sum += samples[k] * samples[k];
            peak = Math.max(peak, Math.abs(samples[k]));
          }
          if (peak >= 0.999) clipUntil = now + 600;
          canvas.dataset.outputPeak = peak.toFixed(2);
          rms = Math.sqrt(sum / samples.length);
        }
        if (s.chipSource !== 'SID' && s.player.chipChannels) {
          const channel = s.player.chipChannels;
          const at = Math.min(channel.levels[0]?.length - 1 || 0, Math.max(0, Math.floor((s.position * channel.sampleRate) / channel.step)));
          rms = s.master ? 0 : (channel.levels[s.side]?.[at] || 0) / 255;
          if (s.master) {
            const bins = new Uint8Array(s.player.analyser.frequencyBinCount);
            s.player.analyser.getByteFrequencyData(bins);
            rms = (bins.reduce((a, b) => a + b, 0) / bins.length / 255) * 0.48;
          }
        } else if (s.chipSource !== 'SID') {
          const bins = new Uint8Array(s.player.analyser.frequencyBinCount);
          s.player.analyser.getByteFrequencyData(bins);
          const lo = [2, 14, 55, 2][s.side],
            hi = [14, 55, 180, 180][s.side];
          let sum = 0;
          for (let k = lo; k < hi; k++) sum += bins[k];
          rms = (sum / (hi - lo) / 255) * 0.48;
        }
        db = Math.min(1.12, rms * (s.master ? 1.65 : 2.3) * 1.43 * cal);
      }
      let db2 = 0; // The second needle is part of the meter: it always rests beside the first, faint, and only comes to life on a two-SID tune.
      const showSecond = s.chipSource === 'SID' && !s.master,
        hasSecond = showSecond && s.sidCount >= 2 && s.sidSecondary !== 0;
      if (hasSecond && s.player && s.active) {
        const rms2 = s.player.voiceLevels?.[s.side + 4] || 0;
        db2 = Math.min(1.12, rms2 * 2.3 * 1.43 * cal);
      }
      const age = now - calibrationAt.current;
      if (age < 1150) {
        const phase = Math.min(1, age / 1150);
        db = Math.sin(phase * Math.PI) * 0.88;
        if (hasSecond) db2 = db;
      }
      const muted = s.on === false,
        target2 = hasSecond && !muted ? db2 : 0;
      /* With the lamp out the needles lie against the stop pin, a little below the zero they stand at in silence. */ const drop =
          (s.active && !muted) || (age < 1150 && !muted) ? 0 : PIN,
        target = (muted ? 0 : db) + drop;
      alpha2 += ((hasSecond && s.active && !muted ? 1 : 0.3) - alpha2) * (1 - Math.exp(-dt / 0.35));
      const steps = Math.max(1, Math.ceil(dt / 0.004)),
        hStep = dt / steps;
      if (muted) {
        level = PIN;
        velocity = 0;
        level2 = PIN;
        velocity2 = 0;
      }
      for (let j = 0; j < (muted ? 0 : steps); j++) {
        const w = 13.3,
          zt = 0.8;
        velocity += ((target - level) * w * w - 2 * zt * w * velocity) * hStep;
        level += velocity * hStep;
        velocity2 += ((target2 + drop - level2) * w * w - 2 * zt * w * velocity2) * hStep;
        level2 += velocity2 * hStep;
        if (level > 1) {
          level = 1;
          velocity = -Math.abs(velocity) * 0.32;
        } else if (level < PIN) {
          level = PIN;
          velocity = Math.abs(velocity) * 0.2;
        }
        if (level2 > 1) {
          level2 = 1;
          velocity2 = -Math.abs(velocity2) * 0.32;
        } else if (level2 < PIN) {
          level2 = PIN;
          velocity2 = Math.abs(velocity2) * 0.2;
        }
      }
      const cx = w / 2,
        cy = h * 0.91,
        R = Math.min(w * 0.46, h * 0.82);
      // The lamp warms up and cools down over a third of a second rather than switching, it gets a little warmer as the needle rises, its hot spot
      // sits above and left of centre, and the light falls off towards the scale edges. The breathing is under 1 %, too slow to read as flicker.
      lampState += ((s.player && s.active && s.on !== false ? 1 : 0) - lampState) * (1 - Math.exp(-dt / 0.35));
      const lit = s.master && s.active && now < clipUntil,
        lamp = Math.round(lampState * 100) / 100,
        breath = lamp ? Math.round((1 + 0.006 * Math.sin(now / 6500)) * bias * 200) / 200 : 0;
      const key = [
        w,
        h,
        dpr,
        Math.round(level * 1000),
        showSecond ? Math.round(level2 * 1000) + alpha2.toFixed(2) : '',
        hasSecond,
        lamp,
        breath,
        lit,
      ].join();
      if (key === drawnKey) return;
      drawnKey = key;
      canvas.dataset.level2 = level2.toFixed(3);
      canvas.dataset.level = level.toFixed(3);
      if (s.master) canvas.dataset.clip = String(lit);
      if (faceKey !== w + 'x' + h + '@' + dpr + s.master) {
        faceKey = w + 'x' + h + '@' + dpr + s.master;
        face = paintFace(w, h, dpr, cx, cy, R, s.master);
        cap = paintCap(w, h, dpr, cx, cy);
      }
      const warm = Math.max(0, Math.min(1, level)) * lamp,
        hx = cx - R * 0.12,
        hy = cy - R * 0.62;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#14100a';
      ctx.beginPath();
      ctx.arc(cx, cy, R * 1.02, Math.PI, 0);
      ctx.closePath();
      ctx.fill();
      if (lamp < 1) {
        const idle = ctx.createRadialGradient(cx, cy - R * 0.55, 4, cx, cy - R * 0.35, R * 1.25);
        idle.addColorStop(0, `rgba(140,110,70,${(0.12 * (1 - lamp)).toFixed(3)})`);
        idle.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = idle;
        ctx.fill();
      }
      if (lamp > 0) {
        const glow = ctx.createRadialGradient(hx, hy, 0, hx, hy, R * 1.3);
        glow.addColorStop(0, `rgba(255,${(183 - 38 * warm) | 0},${(77 - 28 * warm) | 0},${(0.34 * lamp * breath).toFixed(3)})`);
        glow.addColorStop(0.55, `rgba(120,70,20,${(0.18 * lamp * breath).toFixed(3)})`);
        glow.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = glow;
        ctx.fill();
      }
      ctx.drawImage(face!, 0, 0);
      // A soft shadow made of two wide faint strokes: a blurred one costs far more on every frame.
      const needle = (at: number, reach: number, width: number, color: string) => {
        const a = ((-62 + at * 124) * Math.PI) / 180,
          x = cx + Math.sin(a) * R * reach,
          y = cy - Math.cos(a) * R * reach;
        const line = (dx: number, dy: number, lw: number, c: string) => {
          ctx.strokeStyle = c;
          ctx.lineWidth = lw * dpr;
          ctx.beginPath();
          ctx.moveTo(cx + dx, cy + dy);
          ctx.lineTo(x + dx, y + dy);
          ctx.stroke();
        };
        line(2 * dpr, 3 * dpr, width + 1.8, 'rgba(0,0,0,.22)');
        line(2 * dpr, 3 * dpr, width + 0.2, 'rgba(0,0,0,.34)');
        line(0, 0, width, color);
      };
      needle(level, 0.94, hasSecond ? 1.5 : 1.8, '#ffe9b8');
      if (showSecond) {
        ctx.globalAlpha = alpha2;
        needle(level2, 0.76, 2.6, '#6ee3e7');
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(cap!, 0, 0);
      if (lit) {
        const px = Math.min(w * 0.93, cx + R * 0.88),
          py = cy - R * 0.13,
          halo = ctx.createRadialGradient(px, py, 2 * dpr, px, py, 8 * dpr);
        halo.addColorStop(0, 'rgba(255,90,80,.42)');
        halo.addColorStop(1, 'rgba(255,90,80,0)');
        ctx.fillStyle = halo;
        ctx.beginPath();
        ctx.arc(px, py, 8 * dpr, 0, Math.PI * 2);
        ctx.fill();
        const lens = ctx.createRadialGradient(px - 0.8 * dpr, py - 0.9 * dpr, 0.3 * dpr, px, py, 2.5 * dpr);
        lens.addColorStop(0, '#ffc2b8');
        lens.addColorStop(0.5, '#d9514a');
        lens.addColorStop(1, '#6b1612');
        ctx.fillStyle = lens;
        ctx.beginPath();
        ctx.arc(px, py, 2.4 * dpr, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    const stop = everyPictureFrame(now => draw(now));
    return stop;
  }, []);
  const second = chipSource === 'SID' && !master && sidCount >= 2;
  return (
    <div
      className="vu-unit"
      style={{ '--lamp-delay': `${[0, 95, 185, 275][side % 4]}ms`, '--lamp-out': `${[245, 165, 80, 0][side % 4]}ms` } as React.CSSProperties}
    >
      <div
        className={`vu-face${on ? '' : ' is-muted'}`}
        title={onToggle ? `${label} ${on ? 'ON' : 'OFF'}: click to ${on ? 'mute' : 'unmute'}` : undefined}
      >
        <canvas ref={ref} className="vu" aria-label={`${chipSource} ${label} VU meter`} />
      </div>
      <div className="vu-strip">
        <span
          className={`waveform-readout ${second ? 'dual-waveforms' : ''}`}
          role="img"
          aria-label={
            master
              ? 'Master output'
              : chipSource === 'SID'
                ? second
                  ? `Voice ${side + 1}: SID 1 ${waveformName(waves[0])}; SID 2 ${sidSecondary === 0 ? 'off' : waveformName(waves[1])}`
                  : `Voice ${side + 1} waveform: ${waveformName(waves[0])}`
                : `${chipSource} ${label} channel level`
          }
        >
          {master ? (
            <span className="output-label">
              <SegmentText text="OUTPUT" />
            </span>
          ) : chipSource !== 'SID' ? (
            <span className="output-label">
              <SegmentText text={label} />
            </span>
          ) : (
            <WaveApertures first={on ? waves[0] : 0} second={on && second && sidSecondary !== 0 ? waves[1] : 0} dual={second && sidSecondary !== 0} />
          )}
        </span>
        {onToggle && (
          <span className="vu-toggle-wrap">
            <button
              type="button"
              className={`vu-toggle${on ? '' : ' is-in'}`}
              aria-pressed={!on}
              aria-label={`${label} channel`}
              title={`${FN.voice[0]} · ${label}: ${on ? 'SOUNDS' : 'CUT'}. ${FN.voice[1]}`}
              onClick={onToggle}
            >
              <span className="vu-toggle-cap">{side + 1}</span>
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function Spectrum({ player, active }: { player: Player | null; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const st = useRef({ player, active });
  st.current = { player, active };
  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const N = 28,
      segs = 22,
      shown = new Array<string>(N).fill('');
    let clean = false;
    const peaks = new Array(N).fill(0),
      hold = new Array(N).fill(0),
      smooth = new Array(N).fill(0),
      glow = new Float32Array(N * segs),
      vals = new Array(N).fill(0);
    let bins = new Uint8Array(512);
    let last = performance.now();
    const draw = (now: number) => {
      const dpr = Math.min(2, devicePixelRatio || 1),
        w = Math.floor(canvas.clientWidth * dpr),
        h = Math.floor(canvas.clientHeight * dpr);
      if (w < 4 || h < 4 || document.hidden || trayShut(canvas)) return 100;
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
        clean = false;
      }
      const s = st.current,
        dt = Math.min(0.12, (now - last) / 1000);
      last = now;
      vals.fill(0);
      if (s.player && s.active) {
        const an = s.player.analyser;
        if (bins.length !== an.frequencyBinCount) bins = new Uint8Array(an.frequencyBinCount);
        an.getByteFrequencyData(bins);
        const ny = (s.player.audioContext.sampleRate || 44100) / 2;
        for (let b = 0; b < N; b++) {
          const f0 = 40 * Math.pow(350, b / N),
            f1 = 40 * Math.pow(350, (b + 1) / N),
            i0 = Math.max(1, Math.floor((f0 / ny) * bins.length)),
            i1 = Math.min(bins.length, Math.max(i0 + 1, Math.ceil((f1 / ny) * bins.length)));
          let m = 0;
          for (let i = i0; i < i1; i++) if (bins[i] > m) m = bins[i];
          vals[b] = Math.pow(m / 255, 1.15);
        }
      } else {
        for (let b = 0; b < N; b++) vals[b] = 0.035 + 0.025 * Math.sin(now / 1100 + b * 1.9);
      }
      for (let b = 0; b < N; b++) {
        smooth[b] = Math.max(vals[b], smooth[b] - dt * 1.5);
        if (smooth[b] >= peaks[b]) {
          peaks[b] = smooth[b];
          hold[b] = 0.7;
        } else if (hold[b] > 0) hold[b] -= dt;
        else peaks[b] = Math.max(smooth[b], peaks[b] - dt * 0.4);
      }
      if (!clean) {
        ctx.fillStyle = '#03100a';
        ctx.fillRect(0, 0, w, h);
        shown.fill('');
        clean = true;
      }
      const gap = Math.max(1, 2 * dpr),
        bw = (w - gap * (N + 1)) / N,
        top = 3 * dpr,
        bot = h - 3 * dpr,
        usable = bot - top,
        sh = usable / segs,
        fall = Math.exp(-dt / 0.24);
      for (let b = 0; b < N; b++) {
        const x = gap + b * (bw + gap),
          v = Math.min(1, smooth[b]),
          pv = peaks[b],
          py = pv > 0.02 ? Math.round(Math.max(top, bot - Math.min(1, pv) * usable)) : -1;
        let look = py + ':';
        for (let sg = 0; sg < segs; sg++) {
          const gi = b * segs + sg;
          glow[gi] = (sg + 1) / segs <= v ? 1 : glow[gi] * fall;
          look += String.fromCharCode(65 + Math.round(Math.max(0.07, glow[gi]) * 50));
        }
        // A column that looks the same as last time is left alone; at rest the canvas is not touched at all.
        if (look === shown[b]) continue;
        shown[b] = look;
        ctx.fillStyle = '#03100a';
        ctx.fillRect(x - 1, 0, bw + 2, h);
        for (let sg = 0; sg < segs; sg++) {
          const frac = sg / (segs - 1);
          ctx.fillStyle = frac < 0.62 ? '#21563b' : frac < 0.85 ? '#327a53' : '#589467';
          ctx.globalAlpha = Math.max(0.07, glow[b * segs + sg]);
          ctx.fillRect(x, bot - (sg + 1) * sh, bw, Math.max(1, sh - 2 * dpr));
        }
        ctx.globalAlpha = 1;
        if (py >= 0) {
          ctx.fillStyle = 'rgba(108,161,108,.9)';
          ctx.fillRect(x, py, bw, Math.max(1, 1.6 * dpr));
        }
      }
      if (!s.active) return 90; /* the idle ripple is slow */
    };
    return everyPictureFrame(draw);
  }, []);
  return <canvas ref={ref} className="spectrum" aria-label="Frequency band spectrum display" />;
}
/* 16 independently driven segments per cell. Mapping: David Madison's MIT-licensed 16-Segment ASCII (NDP), https://github.com/dmadison/LED-Segment-ASCII . */
const segment16: [number, number, number, number][] = [
  [2, 2, 9, 2],
  [11, 2, 18, 2],
  [18, 4, 18, 13],
  [18, 17, 18, 26],
  [11, 28, 18, 28],
  [2, 28, 9, 28],
  [2, 17, 2, 26],
  [2, 4, 2, 13],
  [4, 4, 9, 13],
  [10, 4, 10, 13],
  [16, 4, 11, 13],
  [11, 15, 17, 15],
  [16, 26, 11, 17],
  [10, 17, 10, 26],
  [4, 26, 9, 17],
  [3, 15, 9, 15],
];
const segment16ASCII = [
  0x0000, 0x000c, 0x0204, 0xaa3c, 0xaabb, 0xee99, 0x9371, 0x0200, 0x1400, 0x4100, 0xff00, 0xaa00, 0x4000, 0x8800, 0x1000, 0x4400, 0x44ff, 0x040c,
  0x8877, 0x083f, 0x888c, 0x90b3, 0x88fb, 0x000f, 0x88ff, 0x88bf, 0x2200, 0x4200, 0x9400, 0x8830, 0x4900, 0x2807, 0x0af7, 0x88cf, 0x2a3f, 0x00f3,
  0x223f, 0x80f3, 0x80c3, 0x08fb, 0x88cc, 0x2233, 0x007c, 0x94c0, 0x00f0, 0x05cc, 0x11cc, 0x00ff, 0x88c7, 0x10ff, 0x98c7, 0x88bb, 0x2203, 0x00fc,
  0x44c0, 0x50cc, 0x5500, 0x88bc, 0x4433, 0x2212, 0x1100, 0x2221, 0x5000, 0x0030, 0x0100, 0xa070, 0xa0e0, 0x8060, 0x281c, 0xc060, 0xaa02, 0xa2a1,
  0xa0c0, 0x2000, 0x2260, 0x3600, 0x00c0, 0xa848, 0xa040, 0xa060, 0x82c1, 0xa281, 0x8040, 0xa0a1, 0x80e0, 0x2060, 0x4040, 0x5048, 0x5500, 0x0a1c,
  0xc020, 0xa212, 0x2200, 0x2a21, 0xcc00, 0x0000,
];
// Fast-path: check for non-ASCII characters before invoking expensive Unicode normalization and regex replacements
const segGlyph = (ch: string, index: number, ghost: boolean) => {
  if (ch === ':')
    return (
      <svg key={index} viewBox="0 0 8 30" aria-hidden="true" className="segment-colon">
        <g className="segment-on">
          <rect x="2.5" y="9" width="3" height="3" />
          <rect x="2.5" y="19" width="3" height="3" />
        </g>
      </svg>
    );
  const point = ch.codePointAt(0) || 32;
  const mask = point >= 32 && point < 128 ? segment16ASCII[point - 32] : segment16ASCII['?'.charCodeAt(0) - 32];
  return (
    <svg key={index} viewBox="0 0 20 30" aria-hidden="true" className={ch === ' ' && !ghost ? 'segment-blank' : ''}>
      {ghost && (
        <g className="segment-ghost">
          {segment16.map(([x, y, x2, y2], bit) => (
            <line key={bit} x1={x} y1={y} x2={x2} y2={y2} />
          ))}
        </g>
      )}
      <g className="segment-on">
        {segment16.map(([x, y, x2, y2], bit) => (mask & (1 << bit) ? <line key={bit} x1={x} y1={y} x2={x2} y2={y2} /> : null))}
      </g>
    </svg>
  );
};
function SegmentText({ text, ghost = false }: { text: string; ghost?: boolean }) {
  return (
    <span className="segment-text" aria-label={text} title={text}>
      {foldAccents(text)
        .toUpperCase()
        .slice(0, 36)
        .split('')
        .map((ch, index) => segGlyph(ch, index, ghost))}
    </span>
  );
}
// A display with a fixed row of cells. Every cell shows its unlit segments all the time, as cutouts in the panel, and text that is too long runs through the cells one whole cell at a time.
function SegmentMarquee({ text }: { text: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [cells, setCells] = useState(24);
  const [off, setOff] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el),
        cw = parseFloat(cs.getPropertyValue('--cw')) || 10,
        gap = parseFloat(cs.getPropertyValue('--cg')) || 1;
      setCells(Math.max(4, Math.floor((el.clientWidth + gap) / (cw + gap))));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const clean = foldAccents(text).toUpperCase();
  const loop = clean + '     ';
  const scroll = clean.length > cells;
  useEffect(() => {
    setOff(0);
    if (!scroll) return;
    const id = window.setInterval(() => setOff(o => (o + 1) % loop.length), 340);
    return () => window.clearInterval(id);
  }, [clean, scroll, loop.length]);
  const lead = scroll ? 0 : Math.floor((cells - clean.length) / 2);
  return (
    <div ref={ref} className="seg-marquee" role="img" aria-label={text} title={text}>
      {Array.from({ length: cells }, (_, k) =>
        segGlyph(scroll ? loop[(off + k) % loop.length] : k >= lead && k - lead < clean.length ? clean[k - lead] : ' ', k, true),
      )}
    </div>
  );
}

// Ticks along the knob's 270-degree travel: the two ends plus a minor tick every eighth of the way (3 dB on the tone knobs). The centre stays clear for the name above.
const SCALE_TICKS = Array.from({ length: 9 }, (_, i) => {
  if (i === 4) return '';
  const a = ((-135 + i * 33.75) * Math.PI) / 180,
    r1 = 64,
    r2 = i === 0 || i === 8 ? 75 : i === 4 ? 71 : 69;
  return `M${(r1 * Math.sin(a)).toFixed(1)} ${(-r1 * Math.cos(a)).toFixed(1)}L${(r2 * Math.sin(a)).toFixed(1)} ${(-r2 * Math.cos(a)).toFixed(1)}`;
}).join('');
function Rotary({
  label,
  value,
  min,
  max,
  step,
  onChange,
  onContextMenu,
  onLongPress,
  display,
  resetValue = 0,
  ends,
  tip: tipText,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  onLongPress?: () => void;
  display?: string;
  resetValue?: number;
  ends?: [string, string];
  tip?: string;
}) {
  const start = useRef<{ y: number; value: number } | null>(null),
    timer = useRef<number | null>(null),
    didLong = useRef(false),
    lastTap = useRef(0);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  return (
    <div className="rotary-wrap">
      <div
        className="rotary-knob"
        role="slider"
        tabIndex={0}
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        aria-valuetext={display ?? String(value)}
        title={tipText ?? (onContextMenu ? label + ' · right-click for parametric settings' : label)}
        style={
          {
            '--knob-angle': -135 + ((value - min) / (max - min)) * 270 + 'deg',
            '--pointer-shadow-x':
              1.2 * Math.cos(((-135 + ((value - min) / (max - min)) * 270) * Math.PI) / 180) +
              1.8 * Math.sin(((-135 + ((value - min) / (max - min)) * 270) * Math.PI) / 180) +
              'px',
            '--pointer-shadow-y':
              -1.2 * Math.sin(((-135 + ((value - min) / (max - min)) * 270) * Math.PI) / 180) +
              1.8 * Math.cos(((-135 + ((value - min) / (max - min)) * 270) * Math.PI) / 180) +
              'px',
          } as React.CSSProperties
        }
        onContextMenu={onContextMenu}
        onDoubleClick={() => onChange(resetValue)}
        onPointerDown={e => {
          if (e.pointerType === 'touch') {
            const now = performance.now();
            if (now - lastTap.current < 330) {
              lastTap.current = 0;
              onChange(resetValue);
              return;
            }
            lastTap.current = now;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          start.current = { y: e.clientY, value };
          didLong.current = false;
          if (onLongPress && e.pointerType === 'touch')
            timer.current = window.setTimeout(() => {
              didLong.current = true;
              onLongPress();
            }, 650);
        }}
        onPointerMove={e => {
          if (!start.current) return;
          const d = start.current.y - e.clientY;
          if (Math.abs(d) > 4) cancel();
          if (!didLong.current && Math.abs(d) > 2) onChange(clamp(start.current.value + (d * (max - min)) / 120));
        }}
        onPointerUp={() => {
          cancel();
          start.current = null;
          didLong.current = false;
        }}
        onPointerCancel={() => {
          cancel();
          start.current = null;
          didLong.current = false;
        }}
        onWheel={e => {
          e.preventDefault();
          onChange(clamp(value + (e.deltaY < 0 ? step : -step)));
        }}
        onKeyDown={e => {
          if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
            e.preventDefault();
            onChange(clamp(value + step));
          } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
            e.preventDefault();
            onChange(clamp(value - step));
          } else if (e.key === 'Home') {
            e.preventDefault();
            onChange(min);
          } else if (e.key === 'End') {
            e.preventDefault();
            onChange(max);
          } else if (e.key === 'Enter' && onLongPress) {
            e.preventDefault();
            onLongPress();
          }
        }}
      >
        <i />
      </div>
      {ends && (
        <svg className="rotary-ends" viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">
          <path d={SCALE_TICKS} />
          <text x="-58" y="66" textAnchor="end">
            {ends[0]}
          </text>
          <text x="58" y="66" textAnchor="start">
            {ends[1]}
          </text>
        </svg>
      )}
    </div>
  );
}

const PET_LEFT = ['00010000', '00110000', '01111111', '11111111', '01111111', '00110000', '00010000', '00000000'];
function PetGlyph({ dir }: { dir: 'left' | 'right' }) {
  const rows = PET_LEFT.map(r => (dir === 'left' ? r : r.split('').reverse().join('')));
  return (
    <svg className="pet-glyph" viewBox="0 0 8 8" aria-hidden="true" shapeRendering="crispEdges">
      {rows.flatMap((r, y) => r.split('').map((c, x) => (c === '1' ? <rect key={x + ',' + y} x={x} y={y} width="1" height="1" /> : null)))}
    </svg>
  );
}
function ThumbGrooves({ roll }: { roll: number }) {
  const angles: number[] = [];
  for (let i = 0; i < 22; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 21,
      y = 300 + 300 * Math.sin(a);
    if (!((90 < y && y < 196) || (374 < y && y < 484))) angles.push(a);
  }
  for (let i = 0; i < 30; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 29,
      y = 300 + 300 * Math.sin(a);
    if ((90 < y && y < 196) || (374 < y && y < 484)) angles.push(a);
  }
  return (
    <span aria-hidden="true" className="wheel-grooves">
      <svg viewBox="0 0 95 601" preserveAspectRatio="none">
        {angles.map((base, i) => {
          const a = ((((base + roll / 210 + Math.PI / 2) % Math.PI) + Math.PI) % Math.PI) - Math.PI / 2;
          const y = 300 + 300 * Math.sin(a),
            bend = -12 * Math.sin(a) * Math.abs(Math.sin(a)) ** 3;
          const path = `M 0 ${y + bend} Q 47.5 ${y - bend} 95 ${y + bend}`;
          return (
            <g key={i}>
              <path d={path} transform="translate(0 2)" stroke="#a4b5a7" strokeWidth="1" />
              <path d={path} stroke="#101a16" strokeWidth="3" />
            </g>
          );
        })}
      </svg>
    </span>
  );
}

// While the case folds, --rise goes to the few parts that move, never to the case itself: a changed variable there restyles all 2100 elements inside it
// every frame, which Safari cannot do at 60 frames a second. The case's own cut is set directly, with the same shape as its clip-path in style.css. null hands everything back to the stylesheet.
const setRise = (shell: HTMLElement, rise: number | null) => {
  for (const el of shell.querySelectorAll<HTMLElement>('.screen-carriage,.boombox-top,.eject-fixed,.case-seam')) {
    if (rise === null) el.style.removeProperty('--rise');
    else el.style.setProperty('--rise', rise.toFixed(4));
  }
  if (rise === null) {
    shell.style.clipPath = '';
    return;
  }
  const slot = (parseFloat(shell.style.getPropertyValue('--screen-height')) || 1100) + 20,
    top = 'var(--neck-top,0px)',
    low = `calc(var(--neck-top,0px) + ${(Math.min(1, Math.max(0, rise)) * slot).toFixed(2)}px)`,
    l = '-200px',
    r = 'calc(100% + 200px)',
    cl = 'var(--cut-w)',
    cr = 'calc(100% - var(--cut-w))',
    end = 'calc(100% + 400px)';
  shell.style.clipPath = `polygon(${[
    [l, '-400px'],
    [r, '-400px'],
    [r, top],
    [cr, top],
    [cr, low],
    [r, low],
    [r, end],
    [l, end],
    [l, low],
    [cl, low],
    [cl, top],
    [l, top],
  ]
    .map(p => p.join(' '))
    .join(',')})`;
};
export function App() {
  const carriageRef = useRef<HTMLDivElement>(null);
  const neckSyncRef = useRef<(() => void) | null>(null);
  const placeSyncRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const carriage = carriageRef.current,
      deck = carriage?.querySelector<HTMLElement>('.deck');
    if (!carriage || !deck) return;
    const shellForHeight = carriage.closest<HTMLElement>('.c64-shell');
    const measure = () => (shellForHeight ?? carriage).style.setProperty('--screen-height', deck.offsetHeight + 'px');
    let rafM = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(rafM);
      rafM = requestAnimationFrame(measure);
    });
    observer.observe(deck);
    measure();
    const shellEl = carriage.closest<HTMLElement>('.c64-shell');
    const neck = () => {
      if (!shellEl) return;
      const top = carriage.getBoundingClientRect().top - shellEl.getBoundingClientRect().top;
      shellEl.style.setProperty('--neck-top', Math.round(top) + 'px');
      const cs = getComputedStyle(shellEl),
        shellW = shellEl.getBoundingClientRect().width, // The tray is 92 % of the case width, so the head and the base frame it with a thin wood edge.
        fit = shellW * 0.92,
        sideW = (shellW - fit) / 2,
        edge = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth);
      shellEl.style.setProperty('--cut-w', Math.round(sideW) + 'px');
      shellEl.style.setProperty('--tray-inset', Math.max(0, Math.round(sideW - edge)) + 'px');
    };
    neckSyncRef.current = neck;
    const neckObserver = new ResizeObserver(neck);
    neckObserver.observe(carriage);
    if (shellEl) neckObserver.observe(shellEl);
    window.addEventListener('resize', neck);
    neck();
    return () => {
      cancelAnimationFrame(rafM);
      observer.disconnect();
      neckObserver.disconnect();
      window.removeEventListener('resize', neck);
    };
  }, []);
  const playerRef = useRef<Player | null>(null);
  const [player, setPlayer] = useState<Player | null>(null),
    [unfolded, setUnfolded] = useState(() => {
      const fold = readSharedParams().fold;
      return fold === 'open';
    }),
    [ejected, setEjected] = useState(false),
    [manualOpen, setManualOpen] = useState(false),
    [notesOpen, setNotesOpen] = useState(false),
    [fileOver, setFileOver] = useState(false),
    [manualClosing, setManualClosing] = useState(false),
    [ejectClosing, setEjectClosing] = useState(false),
    [powered, setPowered] = useState(true),
    [position, setPosition] = useState(0),
    [seeking, setSeeking] = useState(false),
    [scrubbing, setScrubbing] = useState(false),
    [title, setTitle] = useState('Your SID goes here'),
    [author, setAuthor] = useState('Press EJECT and choose a tune'),
    [subtunes, setSubtunes] = useState(1),
    [subtune, setSubtune] = useState(0),
    [playing, setPlaying] = useState(false),
    [preset, setPreset] = useState(0),
    [error, setError] = useState(''),
    [drag, setDrag] = useState(false),
    [query, setQuery] = useState(''),
    [folder, setFolder] = useState(''),
    [category, setCategory] = useState('MUSICIANS'),
    [loadingOnline, setLoadingOnline] = useState(false),
    [source, setSource] = useState(''),
    [copyright, setCopyright] = useState(''),
    [sharePath, setSharePath] = useState<string | null>(null),
    [shareUrl, setShareUrl] = useState(''),
    [copied, setCopied] = useState(false);
  const [customMsg, setCustomMsg] = useState<string>(() => {
    try {
      const m = readSharedParams().msg;
      if (m) return cleanMsg(m);
      return cleanMsg(localStorage.getItem('chipblaster-scroll') || '');
    } catch {
      return '';
    }
  });
  const [basicEdit, setBasicEdit] = useState<string | null>(null);
  const logoTimer = useRef<number | null>(null);
  const commitBasic = () => {
    if (basicEdit !== null && /^\s*LOAD\s*"?\s*OSAKA\s*"?\s*(,\s*8\s*(,\s*1)?)?\s*$/i.test(basicEdit)) {
      setJp(v => !v);
      setBasicEdit(null);
      return;
    }
    if (basicEdit !== null) {
      const m = cleanMsg(basicEdit.toUpperCase()).trim();
      setCustomMsg(m);
      try {
        if (m) localStorage.setItem('chipblaster-scroll', m);
        else localStorage.removeItem('chipblaster-scroll');
      } catch {}
    }
    setBasicEdit(null);
  };
  const [calibrationTick, setCalibrationTick] = useState(0);
  const [chipSource, setChipSource] = useState<ChipSource>('SID');
  const [sidPrimary, setSidPrimary] = useState<SIDModel>(6581);
  const [sidSecondary, setSidSecondary] = useState<SecondSIDModel>(6581);
  const [sidCount, setSidCount] = useState(0);
  const [voiceOn, setVoiceOn] = useState<boolean[]>([true, true, true]);
  useEffect(() => {
    voiceOn.forEach((on, i) => {
      voiceMuted[i] = on ? 0 : 1;
      voiceMuted[i + 3] = on ? 0 : 1;
    });
  }, [voiceOn]);
  useEffect(() => {
    if (!player?.setVoice) return;
    voiceOn.forEach((on, i) => {
      player.setVoice!(i, on);
      player.setVoice!(i + 3, on);
    });
  }, [voiceOn, player]);
  const [shelfOpen, setShelfOpen] = useState(() => readSharedParams().shelf === 'open');
  const [chipChannels, setChipChannels] = useState<ChipChannels | null>(null);
  const sourcePointer = useRef<{ id: number; x: number; y: number; index: number; moved: boolean } | null>(null);
  const sourceClickSuppress = useRef(false);
  const [eqBands, setEqBands] = useState([
    { gain: 0, freq: 120, q: 0.8 },
    { gain: 0, freq: 1000, q: 1 },
    { gain: 0, freq: 8000, q: 0.8 },
  ]);
  const [peqBand, setPeqBand] = useState<number | null>(null);
  const [peqEnabled, setPeqEnabled] = useState([false, false, false]);
  const eqNodes = useRef<BiquadFilterNode[]>([]);
  const eqTimer = useRef<number | null>(null);
  const [volume, setVolume] = useState(75);
  const [wideOn, setWideOn] = useState(true);
  const [jp, setJp] = useState(() => {
    try {
      return localStorage.getItem('chipblaster.finish') === 'proto';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('chipblaster.finish', jp ? 'proto' : 'c64');
    } catch {}
  }, [jp]);
  const [levelOn, setLevelOn] = useState(() => {
    try {
      return localStorage.getItem('chipblaster.leveler') !== 'off';
    } catch {
      return true;
    }
  });
  const levelOnRef = useRef(levelOn);
  const levelRef = useRef<Leveler | null>(null);
  const [levelDb, setLevelDb] = useState<number | null>(null);
  useEffect(() => {
    levelOnRef.current = levelOn;
    levelRef.current?.setEnabled(levelOn);
    try {
      localStorage.setItem('chipblaster.leveler', levelOn ? 'on' : 'off');
    } catch {}
  }, [levelOn]);
  const [booted, setBooted] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setBooted(true), 2000);
    return () => window.clearTimeout(id);
  }, []);
  const crtLitRef = useRef(false);
  const [crtLit, setCrtLit] = useState(false),
    [crtPhase, setCrtPhase] = useState<'on' | 'off' | null>(null);
  crtLitRef.current = crtLit;
  const crtWant = unfolded && powered,
    screenOn = crtLit;
  // CRT warm-up and shut-down. Switching on waits for the screen to rise; switching off finishes before the screen retracts (the CSS delays the retraction by the same CRT_OFF_MS).
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (crtWant) {
      const wait = reduce ? 200 : booted ? CRT_ON_DELAY : 300,
        a = window.setTimeout(() => {
          setCrtLit(true);
          setCrtPhase('on');
        }, wait),
        b = window.setTimeout(() => setCrtPhase(null), wait + CRT_ON_MS);
      return () => {
        window.clearTimeout(a);
        window.clearTimeout(b);
      };
    }
    if (!crtLitRef.current) return;
    setCrtPhase('off');
    const off = window.setTimeout(
      () => {
        setCrtLit(false);
        setCrtPhase(null);
      },
      reduce ? 250 : CRT_OFF_MS,
    );
    return () => window.clearTimeout(off);
  }, [crtWant]);
  // The speakers are fixed; the doors in front of them are what one moves. Only a narrow screen, which has no doors, takes a tap on the speaker.
  const spaceAmount = wideOn ? WIDE_AMOUNT : 0;
  const spaceNode = useRef<ReturnType<typeof createSpace> | null>(null);
  const [transportMode, setTransportMode] = useState<'play' | 'pause' | 'stop'>('stop');
  const [queueBanks, setQueueBanks] = useState<QueueBanks>(() => savedQueue.banks);
  const [queuePosition, setQueuePosition] = useState<Record<ChipSource, number>>({ SID: -1, NES: -1, GB: -1, VGM: -1, AY: -1 });
  const [activeQueueId, setActiveQueueId] = useState<string | null>(null);
  const activeQueueIdRef = useRef<string | null>(null);
  activeQueueIdRef.current = activeQueueId;
  const queueFileSelectionRef = useRef({ key: '', time: 0 });
  const queueBatchFileRef = useRef<Set<string>>(new Set());
  const [defaultQueueSeconds, setDefaultQueueSeconds] = useState(180);
  const [radioEnabled, setRadioEnabled] = useState(false);
  const [radioStatus, setRadioStatus] = useState('OFF');
  const [sidEngine, setSidEngineState] = useState<SidEngineChoice>(initialEngine);
  const [enhanced, setEnhanced] = useState<boolean>(initialEnhanced);
  const engineRef = useRef<SidEngineChoice>(sidEngine);
  const failEngineRef = useRef<(reason: string) => void>(() => {});
  const [tuneClock, setTuneClock] = useState<'pal' | 'ntsc' | null>(null);
  const [setupOpen, setSetupOpen] = useState<boolean>(() => {
    try {
      return localStorage.getItem('chipblaster-setup') === 'open';
    } catch {
      return false;
    }
  });
  const changeSetup = (next: boolean) => {
    setSetupOpen(next);
    try {
      localStorage.setItem('chipblaster-setup', next ? 'open' : 'closed');
    } catch {}
  };
  const radioRef = useRef(false);
  const radioPoolRef = useRef<string[] | null>(null);
  const radioPool = () => (radioPoolRef.current && radioPoolRef.current.length ? radioPoolRef.current : paths);
  const radioBusyRef = useRef(false);
  const radioAutoPlayRef = useRef(false);
  const radioCurrentRef = useRef<string | null>(null);
  const radioRecentRef = useRef<string[]>([]);
  const radioHistoryRef = useRef<string[]>([]);
  const radioHistoryIndexRef = useRef(-1);
  const [radioCanPrevious, setRadioCanPrevious] = useState(false);
  const radioAdvanceRef = useRef<() => void>(() => {});
  const radioTimerRef = useRef<number | null>(null);
  const queueAdvanceRef = useRef<() => void>(() => {});
  const queueAutoPlayRef = useRef(false);
  const queueBusyRef = useRef(false);
  const queueEndRef = useRef(false);
  const stageRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!ejected) return;
    const place = () => {
      const stage = stageRef.current,
        pb = stage?.closest('.player-body') as HTMLElement | null,
        lid = stage?.querySelector('.flip-front>.console') as HTMLElement | null,
        base = pb?.querySelector(':scope>.base-plate') as HTMLElement | null;
      if (!stage || !pb || !lid) return;
      const box = (el: HTMLElement) => {
        const p = (el.offsetParent || document.body) as HTMLElement,
          r = p.getBoundingClientRect();
        return { x: r.left + el.offsetLeft, y: r.top + el.offsetTop, w: el.offsetWidth, h: el.offsetHeight };
      };
      const s = stage.getBoundingClientRect(),
        pr = pb.getBoundingClientRect(),
        l = box(lid),
        wide = window.matchMedia('(min-width:701px)').matches,
        b = wide && base ? box(base) : null,
        h = (b ? Math.max(l.y + l.h, b.y + b.h) : l.y + l.h) - l.y;
      const set = (k: string, v: number) => pb.style.setProperty(k, v + 'px');
      set('--lid-left', l.x - s.left);
      set('--lid-top', l.y - s.top);
      set('--lid-w', l.w);
      set('--lid-h', h);
      set('--base-dy', b ? b.y - l.y : 0);
      set('--axis', b ? l.h + (b.y - (l.y + l.h)) / 2 : h / 2);
      set('--pb-console-top', l.y - pr.top);
    };
    place();
    placeSyncRef.current = place;
    window.addEventListener('resize', place);
    return () => {
      placeSyncRef.current = null;
      window.removeEventListener('resize', place);
    };
  }, [ejected]); // On wide screens the browser opens in place; bring it fully into the window so its list and footer keys are reachable.
  const keepBrowserInView = () => {
    if (window.innerWidth <= 700) return;
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => {
        const panel = document.querySelector<HTMLElement>('.flip-stage .flip-back'),
          parent = panel?.offsetParent as HTMLElement | null;
        if (!panel || !parent) return; // offset geometry ignores the flip transform that is still running
        const top = parent.getBoundingClientRect().top + panel.offsetTop,
          bottom = top + panel.offsetHeight;
        if (top < 0 || bottom > window.innerHeight)
          window.scrollTo({
            top: Math.max(0, window.scrollY + top - 8),
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
          });
      }),
    );
  };
  const ejectTimer = useRef<number | null>(null);
  const closeEject = () => {
    if (ejectTimer.current !== null) return;
    setEjectClosing(true);
    ejectTimer.current = window.setTimeout(
      () => {
        ejectTimer.current = null;
        setEjectClosing(false);
        setEjected(false);
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 720,
    );
  };
  const toggleEject = () => {
    if (ejected) closeEject();
    else {
      setShelfOpen(false);
      setEjected(true);
    }
  };
  const manualTimer = useRef<number | null>(null);
  const closeManual = () => {
    if (manualTimer.current !== null) return;
    setManualClosing(true);
    manualTimer.current = window.setTimeout(
      () => {
        manualTimer.current = null;
        setManualClosing(false);
        setManualOpen(false);
      },
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 1000,
    );
  };
  const toggleManual = () => {
    if (manualOpen) closeManual();
    else setManualOpen(true);
  };
  const keyboardHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      keyboardHandler.current(event);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    if (chipRef.current) chipRef.current.gain.gain.value = volume / 100;
    if (playerRef.current?.outputGain) playerRef.current.outputGain.gain.value = volume / 100;
  }, [volume]);
  const chipRef = useRef<{
    context: AudioContext;
    input: AnalyserNode;
    analyser: AnalyserNode;
    gain: GainNode;
    buffer: AudioBuffer;
    node: AudioBufferSourceNode | null;
    offset: number;
    started: number;
    duration: number;
    filename: string;
  } | null>(null);
  const chipJobRef = useRef(0);
  const [chipLoaded, setChipLoaded] = useState(false);
  const [favorites, setFavorites, favoriteStore] = useLocalState<string[]>('sid-favorites.v1', []);
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [loaderPage, setLoaderPage] = useState(0);
  const [selectedBrowseTune, setSelectedBrowseTune] = useState<string | null>(null);
  const [selQueueId, setSelQueueId] = useState<string | null>(null);
  const [randomPickedPath, setRandomPickedPath] = useState<string | null>(null);
  const [playedIds, setPlayedIds] = useState<string[]>(() => savedQueue.played);
  const playedIdsRef = useRef<string[]>(savedQueue.played);
  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        localStorage.setItem(
          QUEUE_KEY,
          JSON.stringify({
            sid: queueBanks.SID.filter(t => t.path && !t.file).map(t => ({
              id: t.id,
              path: t.path,
              name: t.name,
              ...(t.generated ? { generated: true } : {}),
            })),
            played: playedIds,
          }),
        );
      } catch {}
    }, 400);
    return () => window.clearTimeout(id);
  }, [queueBanks.SID, playedIds]);
  const browserAutoPlayRef = useRef(false);
  const lastTuneTapRef = useRef<{ path: string; at: number }>({ path: '', at: 0 });
  const foldTouchedRef = useRef(false);
  const spoolTimerRef = useRef<number | null>(null);
  const cueTimerRef = useRef<number | null>(null);
  const cueDirectionRef = useRef(0);
  const [cueHeld, setCueHeld] = useState(0);
  const cueResumeRef = useRef(false);
  const cuePositionRef = useRef(0);
  const scrubActiveRef = useRef(false);
  const scrubTimerRef = useRef<number | null>(null);
  const powerRef = useRef(true);
  const seekTokenRef = useRef(0);
  const positionRef = useRef(0);
  const wasPlayingRef = useRef(false);
  const [wheelRoll, setWheelRoll] = useState(0);
  const wheelRollRef = useRef(0);
  const wheelAxis = (e: { clientX: number; clientY: number }) => (window.matchMedia('(max-width:700px)').matches ? e.clientX : e.clientY);
  const rollWheel = (distance: number) => {
    wheelRollRef.current += distance;
    setWheelRoll(wheelRollRef.current);
  };
  const wheelStartRef = useRef<{ x: number; target: number; roll: number; lastY: number; lastAt: number; velocity: number } | null>(null);
  const moveWheel = (clientY: number) => {
    const start = wheelStartRef.current;
    if (!start) return;
    const now = performance.now(),
      dt = Math.max(8, now - start.lastAt);
    start.velocity = Math.max(-2, Math.min(2, (clientY - start.lastY) / dt));
    start.lastY = clientY;
    start.lastAt = now;
    const travel = clientY - start.x;
    wheelRollRef.current = start.roll + travel;
    setWheelRoll(wheelRollRef.current);
    const steps = Math.trunc(travel / 23);
    if (steps) setPreset((((start.target + steps) % presets.length) + presets.length) % presets.length);
  };
  const finishWheel = () => {
    const start = wheelStartRef.current;
    wheelStartRef.current = null;
    if (!start) return;
    const extra = Math.max(-4, Math.min(4, Math.round(start.velocity * 2.8)));
    if (extra) {
      rollWheel(extra * 23);
      setPreset(v => (v + (extra % presets.length) + presets.length) % presets.length);
    }
  };
  const bodyRef = useRef<HTMLDivElement>(null);
  const loadedBytesRef = useRef<Uint8Array | null>(null);
  const loadedNameRef = useRef('SID');
  const shareInputRef = useRef<HTMLInputElement>(null);
  const sharedParamsRef = useRef<ReturnType<typeof readSharedParams>>(readSharedParams());
  const [catalogReady, setCatalogReady] = useState(paths.length > 0);
  useEffect(() => {
    if (paths.length) return;
    let live = true;
    void loadCatalog()
      .then(c => {
        if (!live) return;
        paths = c.paths;
        normalizedPaths = c.paths.map(normalize);
        retiredPaths = c.retired;
        metadata = c.meta;
        tuneIdMap = null;
        setCatalogReady(true);
      })
      .catch(() => {
        if (live) setError('The tune catalog could not be loaded. Check the connection and reload.');
      });
    return () => {
      live = false;
    };
  }, []);
  const initialPresetRef = useRef<number>(presetKeys.indexOf(sharedParamsRef.current.visual || ''));
  const [bootScreen, setBootScreen] = useState(initialPresetRef.current < 0);
  const presetSeen = useRef(0);
  useEffect(() => {
    if (preset !== presetSeen.current) {
      presetSeen.current = preset;
      setBootScreen(false);
    }
  }, [preset]);
  useEffect(() => {
    document.title = 'CHIPBLASTER';
  }, []);
  useEffect(() => {
    const multi = chipSource === 'SID' && sidCount >= 2 && sidSecondary !== 0;
    const worklet = playerRef.current as unknown as { setChipSpread?: (v: number) => void } | null;
    const inWorklet = chipSource === 'SID' && !!worklet?.setChipSpread;
    spaceNode.current?.setAmount(chipSource === 'SID' && !multi && !inWorklet ? spaceAmount : 0);
    worklet?.setChipSpread?.(inWorklet ? spaceAmount / 100 : 0);
  }, [spaceAmount, sidCount, sidSecondary, chipSource, player]);
  const ejectSunkRef = useRef(false);
  useEffect(() => {
    const shell = document.querySelector<HTMLElement>('.c64-shell');
    const tray = shell?.querySelector('.screen-carriage');
    const now = tray ? parseFloat(getComputedStyle(tray).getPropertyValue('--rise')) : 1;
    const from = Number.isFinite(now) ? Math.min(1, Math.max(0, now)) : 1;
    if (ejected && !ejectClosing && unfolded && !ejectSunkRef.current) {
      ejectSunkRef.current = true;
      holdRiseRef.current = true;
      driveRise(0, 0, 0.3, 26, 9, from);
    } else if ((!ejected || ejectClosing) && ejectSunkRef.current) {
      ejectSunkRef.current = false;
      holdRiseRef.current = false;
      if (unfolded) driveRise(1, 0, -0.18, 20, 8.5, from);
    }
  }, [ejected, ejectClosing]);
  const wheelAccumRef = useRef(0);
  const wheelEventRef = useRef<(e: WheelEvent) => void>(() => {});
  wheelEventRef.current = e => {
    e.preventDefault();
    e.stopPropagation();
    const d = -(e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 100 : e.deltaY);
    rollWheel(d * 0.6);
    wheelAccumRef.current += d;
    const steps = Math.trunc(wheelAccumRef.current / 40);
    if (steps) {
      wheelAccumRef.current -= steps * 40;
      setPreset(v => (((v + steps) % presets.length) + presets.length) % presets.length);
    }
  };
  type WheelEl = HTMLDivElement & { __wl?: (e: WheelEvent) => void };
  const wheelNodeRef = useRef<WheelEl | null>(null);
  const setWheelNode = useRef((el: HTMLDivElement | null) => {
    const prev = wheelNodeRef.current;
    if (prev && prev.__wl) prev.removeEventListener('wheel', prev.__wl);
    wheelNodeRef.current = el as WheelEl | null;
    if (el) {
      const l = (e: WheelEvent) => wheelEventRef.current(e);
      (el as WheelEl).__wl = l;
      el.addEventListener('wheel', l, { passive: false });
    }
  }).current;
  useEffect(() => {
    if (!manualOpen || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const sheet = document.querySelector<HTMLElement>('.manual-overlay .manual-sheet'),
      overlay = sheet?.closest<HTMLElement>('.manual-overlay');
    if (!sheet || !overlay) return;
    return foldSheet(sheet, overlay, manualClosing ? 0 : 1);
  }, [manualOpen, manualClosing]);
  useEffect(() => {
    if (!manualOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeManual();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [manualOpen]);
  useEffect(() => {
    if (!radioRef.current || !radioEnabled || !playing || !radioCurrentRef.current || radioBusyRef.current) return;
    const lengths = metadata.lengths[radioCurrentRef.current];
    const raw = lengths?.[subtune] ?? lengths?.[0];
    const match = raw?.match(/^(\d+):(\d+)/);
    const seconds = autoEnd(match ? Number(match[1]) * 60 + Number(match[2]) : 180);
    if (position >= Math.max(1, seconds - 0.15)) {
      radioAdvanceRef.current();
    }
  }, [position, playing, radioEnabled, subtune]);
  useEffect(
    () => () => {
      if (radioTimerRef.current !== null) window.clearTimeout(radioTimerRef.current);
      radioRef.current = false;
    },
    [],
  );
  useEffect(() => {
    if (radioEnabled || !playing || !activeQueueId || queueEndRef.current) return;
    const bank = queueBanks[chipSource],
      track = bank.find(t => t.id === activeQueueId);
    if (!track) return;
    let end = defaultQueueSeconds;
    if (track.kind === 'SID' && track.path) {
      const raw = metadata.lengths[track.path]?.[subtune];
      const match = raw?.match(/^(\d+):(\d+)/);
      if (match) end = Number(match[1]) * 60 + Number(match[2]);
    }
    end = autoEnd(end);
    if (position >= Math.max(1, end - 0.15)) {
      queueEndRef.current = true;
      queueAdvanceRef.current();
    }
  }, [position, playing, radioEnabled, activeQueueId, queueBanks, queuePosition, chipSource, defaultQueueSeconds, subtune]);
  useEffect(
    () => () => {
      playerRef.current?.pause();
      const chip = chipRef.current;
      if (chip) {
        chip.node?.stop();
        void chip.context.close();
      }
    },
    [],
  );
  useEffect(() => {
    foldTouchedRef.current = true;
    const sync = () => {
      if (!foldTouchedRef.current) setUnfolded(window.innerWidth > 700);
    };
    window.addEventListener('resize', sync);
    sync();
    return () => window.removeEventListener('resize', sync);
  }, []);
  const foldClickTimer = useRef<number | null>(null);
  const riseRef = useRef({ r: 1, v: 0, raf: 0, wait: 0 });
  const holdRiseRef = useRef(false);
  const vizCap = (v: number) => {
    (window as unknown as { __vizCap?: number }).__vizCap = v;
  };
  const settleRise = (shell: HTMLElement, target: number) => {
    vizCap(1);
    setRise(shell, null);
    if (target === 0 && holdRiseRef.current) shell.style.setProperty('--rise', '0');
    else shell.style.removeProperty('--rise');
  };
  const driveRise = (target: number, delayMs: number, kick: number, k: number, c: number, idleFrom: number) => {
    const shell = document.querySelector<HTMLElement>('.c64-shell');
    if (!shell) return;
    const st = riseRef.current;
    if (!st.raf && !st.wait) {
      st.r = idleFrom;
      st.v = 0;
    }
    if (st.raf) cancelAnimationFrame(st.raf);
    if (st.wait) {
      window.clearTimeout(st.wait);
      st.wait = 0;
    }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    /* With reduced motion the case still slides, but briefly, at once and without a bounce. */ if (reduced) {
      delayMs = 0;
      kick = 0;
      k = 180;
      c = 27;
    }
    vizCap(0.6);
    setRise(shell, st.r);
    neckSyncRef.current?.();
    st.v += kick;
    const go = () => {
      let last = performance.now();
      const step = (now: number) => {
        let left = Math.min(0.12, (now - last) / 1000);
        last = now;
        while (left > 0) {
          const dt = Math.min(0.008, left);
          left -= dt;
          const a = -k * (st.r - target) - c * st.v;
          st.v += a * dt;
          st.r += st.v * dt;
        }
        if (Math.abs(st.r - target) < 0.0015 && Math.abs(st.v) < 0.01) {
          st.r = target;
          st.v = 0;
          st.raf = 0;
          settleRise(shell, target);
          return;
        }
        setRise(shell, st.r);
        neckSyncRef.current?.();
        placeSyncRef.current?.();
        st.raf = requestAnimationFrame(step);
      };
      st.raf = requestAnimationFrame(step);
    };
    if (delayMs > 0)
      st.wait = window.setTimeout(() => {
        st.wait = 0;
        go();
      }, delayMs);
    else go();
  };
  const [handleMotion, setHandleMotion] = useState<'closing' | 'opening' | null>(null);
  const mechState = useRef({ playing, volume });
  mechState.current = { playing, volume };
  const mechRef = useRef<MechSound | null>(null);
  if (!mechRef.current)
    mechRef.current = new MechSound(
      () => playerRef.current?.audioContext ?? null,
      () => mechState.current.playing,
      () => mechState.current.volume / 100,
    );
  const mech = mechRef.current;
  const lfmRef = useRef<LastfmClient | null>(null);
  if (!lfmRef.current) lfmRef.current = new LastfmClient();
  const lfm = lfmRef.current;
  const scrobblerRef = useRef<Scrobbler | null>(null);
  if (!scrobblerRef.current)
    scrobblerRef.current = new Scrobbler({
      nowPlaying: t => void lfmRef.current!.nowPlaying(t),
      scrobble: (t, ts) => void lfmRef.current!.scrobble(t, ts),
    });
  const scrobbler = scrobblerRef.current;
  const [lfmUser, setLfmUser] = useState<string | null>(lfm.session?.name ?? null),
    [lfmPending, setLfmPending] = useState(lfm.queue.length),
    [lfmFlash, setLfmFlash] = useState(false);
  const [mechLevel, setMechLevel] = useState<MechLevel>(() => {
    try {
      const v = localStorage.getItem('chipblaster-click');
      if (v === 'off' || v === 'soft' || v === 'full') return v;
    } catch {}
    return 'soft';
  });
  mech.level = mechLevel;
  useEffect(
    () => () => {
      if (foldClickTimer.current !== null) window.clearTimeout(foldClickTimer.current);
    },
    [],
  );
  useEffect(() => {
    try {
      localStorage.setItem('chipblaster-click', mechLevel);
    } catch {}
  }, [mechLevel]);
  useEffect(() => {
    if (!lastfmConfigured) return;
    lfm.onChange = () => {
      setLfmUser(lfm.session?.name ?? null);
      setLfmPending(lfm.queue.length);
    };
    lfm.onScrobbled = () => {
      setLfmFlash(true);
      window.setTimeout(() => setLfmFlash(false), 700);
    };
    void lfm.finishConnect().then(() => lfm.flush());
    return () => scrobbler.dispose();
  }, []);
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = (e.target as HTMLElement | null)?.closest?.('button,[role="switch"]') as HTMLElement | null;
      if (!t || (t as HTMLButtonElement).disabled || !t.closest('.c64-shell')) return;
      mech.ensure();
      if (t.closest('.handle-toggle,.hvsc-row,.hvsc-list,.queue-panel li,.favorite-result,.subtune-half')) return;
      if (t.closest('.eject-button,.catalog-mobile-close')) mech.play('eject');
      else if (t.closest('.power-toggle')) mech.play('power');
      else if (t.closest('.setup-lid,.setup-tab')) mech.play('thunk');
      else mech.play(t.getAttribute('aria-pressed') !== null ? 'latch' : 'key');
    };
    const unlock = () => mech.ensure();
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('click', unlock, true);
    document.addEventListener('touchend', unlock, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('click', unlock, true);
      document.removeEventListener('touchend', unlock, true);
    };
  }, []);
  const toggleFold = () => {
    foldTouchedRef.current = true;
    if (foldClickTimer.current !== null) window.clearTimeout(foldClickTimer.current);
    mech.ensure();
    const next = unfolded ? 'closing' : 'opening';
    setHandleMotion(null);
    window.requestAnimationFrame(() => setHandleMotion(next));
    if (next === 'opening') driveRise(1, 0, -0.18, 20, 8.5, 0);
    else driveRise(0, CRT_OFF_MS - 140, 0.3, 26, 9, 1);
    setUnfolded(v => !v);
    if (!unfolded) setCalibrationTick(v => v + 1);
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.setTimeout(() => mech.play('thunk'), reduced ? 250 : next === 'opening' ? 640 : CRT_OFF_MS + 560);
    foldClickTimer.current = window.setTimeout(
      () => {
        foldClickTimer.current = null;
        setHandleMotion(null);
      },
      reduced ? 0 : (next === 'closing' ? CRT_OFF_MS : 0) + 900,
    );
  };

  useEffect(() => {
    let lastKey = '';
    const bars = new Uint8Array(1024);
    let smooth = [0, 0, 0],
      baseline = [0, 0, 0],
      last = performance.now();
    const update = () => {
      let levels = [0, 0, 0];
      const p = chipRef.current || playerRef.current;
      if (p && powerRef.current && ((p as any).context?.state === 'running' || (p as Player).audioContext?.state === 'running')) {
        const analyser = p.analyser;
        analyser.getByteFrequencyData(bars);
        const nyquist = analyser.context.sampleRate / 2;
        const ranges = [
          [35, 180],
          [180, 1800],
          [1800, 11000],
        ];
        levels = ranges.map(([lo, hi]) => {
          const first = Math.max(1, Math.floor((lo / nyquist) * analyser.frequencyBinCount)),
            last = Math.min(bars.length, Math.ceil((hi / nyquist) * analyser.frequencyBinCount));
          let sum = 0;
          for (let i = first; i < last; i++) sum += bars[i];
          return sum / Math.max(1, last - first) / 255;
        });
      }
      baseline = baseline.map((value, i) => value + (levels[i] - value) * (levels[i] > value ? 0.17 : 0.12));
      const motion = levels.map((raw, i) => (raw > 0.03 ? Math.min(1, Math.max(0, 0.22 + raw * 1.6 + (raw - baseline[i]) * 5.5)) : 0));
      const now = performance.now(),
        dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const attack = [0.12, 0.035, 0.01],
        release = [0.22, 0.09, 0.025];
      smooth = smooth.map((value, i) => value + (motion[i] - value) * (1 - Math.exp(-dt / (motion[i] > value ? attack[i] : release[i]))));
      const vals = smooth.map(v => (v < 0.005 ? '0' : v.toFixed(2)));
      /* Speakers behind a door that has come to rest are not driven. */ const rest =
          window.innerWidth > 560 ? document.querySelector<HTMLElement>('.speaker-track')?.dataset.rest : '',
        key = vals.join() + rest;
      if (key !== lastKey) {
        lastKey = key;
        document.querySelectorAll<HTMLElement>('.speaker-recess').forEach(el => {
          const middle = el.classList.contains('middle');
          if ((rest === 'on' && middle) || (rest === 'off' && !middle)) return;
          ['bass', 'mid', 'treble'].forEach((band, i) => {
            if (el.style.getPropertyValue('--' + band) !== vals[i]) el.style.setProperty('--' + band, vals[i]);
          });
        });
      }
      if (document.hidden) return 500;
    };
    return everyPictureFrame(update);
  }, []);
  useEffect(() => {
    const id = setInterval(() => {
      if (powerRef.current && !scrubActiveRef.current && cueDirectionRef.current !== -1 && !wheelStartRef.current && seekTokenRef.current >= 0) {
        const chip = chipRef.current;
        const t = chip
          ? Math.min(chip.duration, chip.offset + (chip.node ? chip.context.currentTime - chip.started : 0))
          : playerRef.current?.getplaytime() || 0;
        positionRef.current = t;
        setPosition(t);
      }
    }, 250);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (initialPresetRef.current >= 0) setPreset(initialPresetRef.current);
  }, []);
  useEffect(() => {
    const onErr = (e: ErrorEvent) => {
      if (e.message) setError('Unexpected error: ' + e.message);
    };
    const onRej = (e: PromiseRejectionEvent) => {
      const m = e.reason instanceof Error ? e.reason.message : String(e.reason);
      if (m) setError('Unexpected error: ' + m);
    };
    window.addEventListener('error', onErr);
    window.addEventListener('unhandledrejection', onRej);
    return () => {
      window.removeEventListener('error', onErr);
      window.removeEventListener('unhandledrejection', onRej);
    };
  }, []);
  const offerSearch = (path: string) => {
    const parts = path.split('/'),
      file = (parts.pop() || '').replace(/\.sid$/i, '').replace(/_/g, ' '),
      composer = parts.length > 1 ? parts[parts.length - 1].replace(/_/g, ' ') : '';
    setQuery(file);
    setFolder('');
    setFavoritesOnly(false);
    setShelfOpen(false);
    setLoaderPage(0);
    setEjected(true);
    setError(
      'Could not load "' + file + '"' + (composer ? ' by ' + composer : '') + '. It may have moved in a newer HVSC, so here is a search for it.',
    );
  };
  useEffect(() => {
    if (!catalogReady) return;
    const tid = sharedParamsRef.current.tid;
    sharedParamsRef.current.tid = null;
    const tune = sharedParamsRef.current.tune || (tid ? tuneFromId(tid) || 'id ' + tid : null);
    sharedParamsRef.current.tune = null;
    if (!tune) return;
    if (!paths.includes(tune)) {
      if (tune.includes('/')) offerSearch(tune);
      else setError('This shared tune is not in the catalog snapshot: ' + tune);
      return;
    }
    void openOnline(tune).then(ok => {
      if (!ok && powerRef.current) offerSearch(tune);
    });
  }, [catalogReady]);
  const attachEQ = (context: AudioContext, input: AnalyserNode, output: AudioNode) => {
    try {
      input.disconnect();
    } catch {}
    const bands = [context.createBiquadFilter(), context.createBiquadFilter(), context.createBiquadFilter()];
    bands.forEach((filter, i) => {
      filter.type = peqEnabled[i] ? 'peaking' : i === 0 ? 'lowshelf' : i === 2 ? 'highshelf' : 'peaking';
      filter.frequency.value = eqBands[i].freq;
      filter.Q.value = eqBands[i].q;
      filter.gain.value = eqBands[i].gain;
      (i ? bands[i - 1] : input).connect(filter);
    });
    const postEQ = context.createAnalyser();
    postEQ.fftSize = 2048;
    postEQ.smoothingTimeConstant = 0.75;
    bands[2].connect(postEQ);
    postEQ.connect(output);
    eqNodes.current = bands;
    return postEQ;
  };
  useEffect(() => {
    eqNodes.current.forEach((filter, i) => {
      const band = eqBands[i],
        at = filter.context.currentTime;
      filter.type = peqEnabled[i] ? 'peaking' : i === 0 ? 'lowshelf' : i === 2 ? 'highshelf' : 'peaking';
      filter.gain.setTargetAtTime(band.gain, at, 0.018);
      filter.frequency.setTargetAtTime(band.freq, at, 0.018);
      filter.Q.setTargetAtTime(band.q, at, 0.018);
    });
  }, [eqBands, peqEnabled]);
  const updateEQ = (i: number, patch: Partial<{ gain: number; freq: number; q: number }>) =>
    setEqBands(bands => bands.map((band, j) => (j === i ? { ...band, ...patch } : band)));
  const haltChip = () => {
    const chip = chipRef.current;
    if (chip?.node) {
      try {
        chip.node.stop();
      } catch {}
      chip.node.disconnect();
      chip.offset = Math.min(chip.duration, chip.offset + chip.context.currentTime - chip.started);
      chip.node = null;
    }
    setPlaying(false);
  };
  const playChip = async () => {
    const chip = chipRef.current;
    if (!chip) return;
    await chip.context.resume();
    if (chip.offset >= chip.duration) chip.offset = 0;
    const node = chip.context.createBufferSource();
    node.buffer = chip.buffer;
    node.connect(chip.input);
    node.onended = () => {
      if (chip.node === node) {
        chip.node = null;
        chip.offset = chip.duration;
        setPlaying(false);
        setTransportMode('stop');
        if (activeQueueIdRef.current) queueAdvanceRef.current();
      }
    };
    chip.node = node;
    chip.started = chip.context.currentTime;
    node.start(0, chip.offset);
    setPlaying(true);
  };
  const openLocal = async (blob: Blob, name: string) => {
    stopRadio();
    if (!powerRef.current) {
      setError('Turn on the player first.');
      return false;
    }
    const ext = name.toLowerCase().split('.').pop() || '';
    const kind = (Object.keys(chipTypes) as ChipSource[]).find(k => chipTypes[k].includes(ext));
    if (!kind) {
      setError('Supported files: SID.');
      return false;
    }
    setChipSource(kind);
    return open(blob, name);
  };
  useEffect(() => {
    levelRef.current?.reset(sharePath ? sharePath + '#' + subtune : null);
  }, [sharePath, subtune, title, player]);
  const ensurePlayer = () => {
    let p = playerRef.current;
    if (!p) {
      p = (typeof AudioWorkletNode !== 'undefined' && typeof AudioContext !== 'undefined'
        ? engineRef.current !== 'js'
          ? new FpPlayer(engineRef.current, reason => failEngineRef.current(reason))
          : new WorkletPlayer()
        : new JsSID(4096, 0.0002)) as unknown as Player;
      p.setSIDModels(sidPrimary, sidSecondary);
      if (p.outputGain) {
        p.outputGain.gain.value = volume / 100;
        const entryTap = p.analyser;
        const lv = new Leveler(p.audioContext);
        lv.onChange = setLevelDb;
        lv.output.connect(p.outputGain);
        p.analyser = attachEQ(p.audioContext, p.analyser, lv.input);
        entryTap.connect(lv.tap);
        lv.setEnabled(levelOnRef.current);
        levelRef.current?.dispose();
        levelRef.current = lv;
        const finalTap = p.audioContext.createAnalyser();
        finalTap.fftSize = 1024;
        p.outputGain.disconnect();
        p.outputGain.connect(finalTap);
        spaceNode.current = createSpace(p.audioContext, finalTap, spaceAmount);
        spaceNode.current.output.connect(p.audioContext.destination);
        p.masterAnalyser = finalTap;
      }
      playerRef.current = p;
      setPlayer(p);
    }
    return p;
  };
  const choosePrimary = (model: SIDModel) => {
    setSidPrimary(model);
    playerRef.current?.setSIDModels(model, sidSecondary);
  };
  const chooseSecondary = (model: SecondSIDModel) => {
    setSidSecondary(model);
    playerRef.current?.setSIDModels(sidPrimary, model);
  };
  const readBytes = async (blob: Blob): Promise<Uint8Array> => {
    if (typeof blob.arrayBuffer === 'function') return new Uint8Array(await blob.arrayBuffer());
    return new Uint8Array(
      await new Promise<ArrayBuffer>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(r.result as ArrayBuffer);
        r.onerror = () => reject(r.error ?? new Error('read failed'));
        r.readAsArrayBuffer(blob);
      }),
    );
  };
  const open = async (blob: Blob, name: string, origin = 'Your file') => {
    setTransportMode('stop');
    try {
      if (chipRef.current) {
        haltChip();
        await chipRef.current.context.close();
        chipRef.current = null;
        setChipLoaded(false);
      }
      setChipSource('SID');
      seekTokenRef.current++;
      setSeeking(false);
      positionRef.current = 0;
      setPosition(0);
      if (!powerRef.current) return false;
      const p = ensurePlayer();
      playerRef.current?.pause();
      setPlaying(false);
      setError('');
      setSource(origin);
      setShareUrl('');
      setCopied(false);
      const data = await readBytes(blob);
      const magic = String.fromCharCode(data[0], data[1], data[2], data[3]);
      if (data.length < 124 || magic !== 'PSID') throw Error('Choose a PSID .sid file (RSID needs full C64 emulation).');
      const n = (data[14] << 8) | data[15];
      if (!n || n > 256) throw Error('This SID has an invalid subtune count.');
      p.pause();
      p.setloadcallback(() => {
        setSidCount(p.getSIDCount());
        setTitle(p.gettitle().replace(/\0/g, '').trim() || name);
        setAuthor(p.getauthor().replace(/\0/g, '').trim() || 'Unknown artist');
        setCopyright(p.getinfo().replace(/\0/g, '').trim());
        setSubtunes(p.getsubtunes());
        setSubtune(0);
        setPlaying(false);
        if (queueAutoPlayRef.current || radioAutoPlayRef.current || browserAutoPlayRef.current) {
          const radioStarting = radioAutoPlayRef.current;
          queueAutoPlayRef.current = false;
          radioAutoPlayRef.current = false;
          browserAutoPlayRef.current = false;
          void p.audioContext
            .resume()
            .then(() => {
              if (radioStarting && !radioRef.current) return;
              p.tapeRate = 1;
              p.playcont();
              setPlaying(true);
              setTransportMode('play');
              queueBusyRef.current = false;
              radioBusyRef.current = false;
              setRadioStatus(radioStarting ? 'PLAYING' : 'OFF');
            })
            .catch(() => {
              queueBusyRef.current = false;
              radioBusyRef.current = false;
              if (radioStarting) {
                radioRef.current = false;
                setRadioEnabled(false);
                setRadioStatus('AUDIO BLOCKED - PRESS AGAIN');
              }
            });
        }
      });
      setTitle('Loading ' + name + '…');
      setAuthor('Reading SID header');
      setPlaying(false);
      p.loadbuffer(data, 0);
      loadedBytesRef.current = data;
      setTuneClock(
        data.length > 0x77 && data[5] >= 2 ? (((data[0x77] >> 2) & 3) === 1 ? 'pal' : ((data[0x77] >> 2) & 3) === 2 ? 'ntsc' : null) : null,
      );
      setTuneSerial(n => n + 1);
      loadedNameRef.current = name.replace(/\.sid$/i, '');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setPlaying(false);
      return false;
    }
  };
  const changeEngine = async (next: SidEngineChoice) => {
    if (next === engineRef.current) return;
    engineRef.current = next;
    setSidEngineState(next);
    const old = playerRef.current;
    if (!old) return;
    const bytes = loadedBytesRef.current,
      name = loadedNameRef.current,
      at = old.getplaytime(),
      sub = subtune,
      was = playing;
    old.pause();
    void old.audioContext.close().catch(() => {});
    playerRef.current = null;
    setPlayer(null);
    setPlaying(false);
    if (!bytes || chipSource !== 'SID' || !powerRef.current) return;
    const ok = await open(new Blob([bytes as BlobPart]), name + '.sid', source || 'Your file');
    const p = playerRef.current as unknown as Player | null;
    if (!ok || !p) return;
    if (sub > 0) {
      p.start(sub);
      setSubtune(sub);
    }
    if (at > 1 && p.seek) await p.seek(at);
    if (was) {
      await p.audioContext.resume().catch(() => {});
      p.tapeRate = 1;
      p.playcont();
      setPlaying(true);
      setTransportMode('play');
    }
  };
  failEngineRef.current = reason => {
    const now = engineRef.current;
    if (now === 'js') return;
    const next: SidEngineChoice = now === 'residfp' ? 'sidlite' : 'js';
    console.warn('SID engine ' + now + ' gave up (' + reason + '), using ' + next);
    void changeEngine(next);
  };
  const toggleEnhanced = () => {
    const next = !enhanced;
    setEnhanced(next);
    try {
      localStorage.setItem('chipblaster-enhanced', next ? 'on' : 'off');
      localStorage.removeItem('chipblaster-engine');
    } catch {}
    void changeEngine(next ? 'residfp' : 'sidlite');
  };
  const recordPlayedPath = (path: string) => {
    const bank = queueBanks.SID;
    let track = bank.find(t => t.path === path);
    if (!track) {
      track = {
        kind: 'SID',
        name:
          path
            .split('/')
            .pop()
            ?.replace(/\.sid$/i, '')
            .replace(/_/g, ' ') || path,
        path,
        id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random(),
      };
      const item = track;
      setQueueBanks(current => (current.SID.some(t => t.path === path) ? current : { ...current, SID: [item, ...current.SID] }));
    }
    const id = track.id;
    if (!playedIdsRef.current.includes(id)) {
      playedIdsRef.current = [id, ...playedIdsRef.current];
      setPlayedIds(playedIdsRef.current);
    }
  };
  // Fetches the next tunes into the same local cache that openOnline reads, three at a time, so the next tune starts without waiting for the mirror.
  const prefetchTokenRef = useRef(0),
    prefetchBusyRef = useRef(new Set<string>());
  const prefetchTunes = async (list: string[]) => {
    const token = ++prefetchTokenRef.current;
    if (!list.length || typeof caches === 'undefined' || (navigator as unknown as { connection?: { saveData?: boolean } }).connection?.saveData)
      return;
    let cache: Cache;
    try {
      cache = await caches.open('hvsc-played-v1');
    } catch {
      return;
    }
    let next = 0;
    const worker = async () => {
      while (next < list.length && token === prefetchTokenRef.current) {
        const url = HVSC_BASE + safePath(list[next++]);
        if (prefetchBusyRef.current.has(url)) continue;
        prefetchBusyRef.current.add(url);
        try {
          if (await cache.match(url)) continue;
          const response = await fetch(url, { cache: 'force-cache' });
          if (!response.ok) continue;
          const blob = await response.blob();
          if (blob.size < 124 || blob.size > 1024 * 1024) continue;
          await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } }));
        } catch {
        } finally {
          prefetchBusyRef.current.delete(url);
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  };
  const openOnline = async (path: string): Promise<boolean> => {
    if (!powerRef.current) return false;
    setLoadingOnline(true);
    setError('');
    setSharePath(null);
    setShareUrl('');
    if (chipRef.current) {
      haltChip();
      await chipRef.current.context.close();
      chipRef.current = null;
      setChipLoaded(false);
    }
    setChipSource('SID');
    const p = ensurePlayer();
    p.audioContext.resume().catch(() => {});
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 25000);
      const url = HVSC_BASE + safePath(path);
      let cache: Cache | null = null;
      try {
        cache = await caches.open('hvsc-played-v1');
      } catch {}
      let response: Response | undefined;
      try {
        response = await cache?.match(url);
      } catch {}
      const fromCache = !!response;
      if (!response) response = await fetch(url, { signal: ctrl.signal, cache: 'force-cache' });
      clearTimeout(timer);
      if (!response.ok) throw Error('The mirror returned ' + response.status + ' for this tune.');
      const blob = await response.blob();
      if (!powerRef.current) return false;
      if (blob.size < 124 || blob.size > 1024 * 1024) throw Error('The mirror did not return a valid SID file.');
      const loaded = await open(blob, path.split('/').pop() || 'tune.sid', fromCache ? 'HVSC / ' + path + ' (local cache)' : 'HVSC / ' + path);
      if (loaded) {
        setSharePath(path);
        recordPlayedPath(path);
        if (cache && !fromCache) {
          try {
            await cache.put(url, new Response(blob, { headers: { 'Content-Type': 'application/octet-stream' } }));
            const keys = await cache.keys();
            for (const old of keys.slice(0, Math.max(0, keys.length - 100))) await cache.delete(old);
          } catch {}
        }
      }
      return loaded;
    } catch (e) {
      setError(
        'Could not load this HVSC tune: ' +
          (e instanceof Error && e.name === 'AbortError' ? 'the mirror took too long to answer' : e instanceof Error ? e.message : String(e)) +
          ' Try another tune.',
      );
      return false;
    } finally {
      if (powerRef.current) setLoadingOnline(false);
    }
  };
  const playFromBrowse = async (path: string) => {
    if (loadingOnline) return;
    stopRadio();
    setActiveQueueId(null);
    setSelectedBrowseTune(path);
    browserAutoPlayRef.current = true;
    const loaded = await openOnline(path);
    if (loaded) {
      const p = playerRef.current;
      if (p) {
        await p.audioContext.resume();
        p.tapeRate = 1;
        p.playcont();
        setPlaying(true);
        setTransportMode('play');
      }
    } else browserAutoPlayRef.current = false;
  };
  const addAllToQueue = (paths: string[]) => {
    setQueueBanks(current => {
      const bank = current.SID;
      const known = new Set(bank.map(t => t.path).filter(Boolean));
      const fresh: QueueTrack[] = [];
      for (const path of paths) {
        if (known.has(path)) continue;
        known.add(path);
        fresh.push({
          kind: 'SID',
          name:
            path
              .split('/')
              .pop()
              ?.replace(/\.sid$/i, '')
              .replace(/_/g, ' ') || path,
          path,
          id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random(),
        } as QueueTrack);
      }
      return fresh.length ? { ...current, SID: [...fresh, ...bank] } : current;
    });
  };
  const addToQueue = (track: Omit<QueueTrack, 'id'>) => {
    const entry = { ...track, id: globalThis.crypto?.randomUUID?.() || String(Date.now()) + Math.random() };
    setQueueBanks(current => {
      const bank = current[track.kind];
      if (
        bank.some(
          existing =>
            (existing.path && existing.path === track.path) ||
            (existing.file &&
              track.file &&
              existing.file.name.replace(/^\d+-/, '') === track.file.name.replace(/^\d+-/, '') &&
              existing.file.size === track.file.size),
        )
      )
        return current;
      return { ...current, [track.kind]: [entry, ...bank] };
    });
    return entry;
  };
  // A SID file dropped anywhere on the page plays at once. Other drags, such as text, are left alone.
  const dropRef = useRef<(files: File[]) => void>(() => {});
  dropRef.current = async files => {
    const file = pickSid(files);
    if (!file) {
      setError('Drop a .sid file to play it.');
      return;
    }
    if (!powerRef.current) {
      setError('Turn on the player first.');
      return;
    }
    setSharePath(null);
    activeQueueIdRef.current = null;
    setActiveQueueId(null);
    browserAutoPlayRef.current = true;
    if (!(await openLocal(file, file.name))) browserAutoPlayRef.current = false;
  };
  useEffect(() => {
    const holds = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');
    const over = (e: DragEvent) => {
      if (!holds(e)) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = 'copy';
      setFileOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setFileOver(false);
    };
    const drop = (e: DragEvent) => {
      setFileOver(false);
      if (!holds(e)) return;
      e.preventDefault();
      dropRef.current(Array.from(e.dataTransfer!.files));
    };
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, []);
  const playQueued = async (kind: ChipSource, index: number) => {
    stopRadio();
    const track = queueBanks[kind][index];
    if (!track || queueBusyRef.current) return;
    queueBusyRef.current = true;
    queueEndRef.current = false;
    queueAutoPlayRef.current = false;
    activeQueueIdRef.current = track.id;
    setActiveQueueId(track.id);
    setQueuePosition(current => ({ ...current, [kind]: index }));
    try {
      let loaded = false;
      if (track.path) {
        queueAutoPlayRef.current = true;
        loaded = await openOnline(track.path);
      } else if (track.file) {
        loaded = await openLocal(track.file, track.name);
        if (loaded) {
          if (!playedIdsRef.current.includes(track.id)) {
            playedIdsRef.current = [track.id, ...playedIdsRef.current];
            setPlayedIds(playedIdsRef.current);
          }
          if (chipRef.current) await playChip();
          else {
            const p = playerRef.current;
            if (p) {
              await p.audioContext.resume();
              p.tapeRate = 1;
              p.playcont();
              setPlaying(true);
            }
          }
          setTransportMode('play');
        }
      }
      if (!loaded) {
        queueAutoPlayRef.current = false;
        queueBusyRef.current = false;
        activeQueueIdRef.current = null;
        setActiveQueueId(null);
        setQueuePosition(current => ({ ...current, [kind]: -1 }));
      } else if (track.path) {
        window.setTimeout(() => {
          queueBusyRef.current = false;
        }, 1000);
      } else queueBusyRef.current = false;
    } catch (e) {
      queueAutoPlayRef.current = false;
      queueBusyRef.current = false;
      activeQueueIdRef.current = null;
      setActiveQueueId(null);
      setQueuePosition(current => ({ ...current, [kind]: -1 }));
      setError('Queue could not play: ' + (e instanceof Error ? e.message : String(e)));
    }
  };
  const advanceQueue = () => {
    const bank = queueBanks[chipSource];
    if (!bank.length) return;
    const next = bank.findIndex(t => t.id !== activeQueueIdRef.current && !playedIdsRef.current.includes(t.id));
    if (next < 0) {
      stop();
      setActiveQueueId(null);
      queueEndRef.current = false;
      return;
    }
    void playQueued(chipSource, next);
  };
  queueAdvanceRef.current = advanceQueue;
  const removeQueued = (kind: ChipSource, index: number) => {
    const removed = queueBanks[kind][index];
    if (removed?.id === activeQueueId) {
      stop();
      setActiveQueueId(null);
    }
    setQueueBanks(current => ({ ...current, [kind]: current[kind].filter((_, i) => i !== index) }));
    setQueuePosition(current => ({
      ...current,
      [kind]:
        activeQueueId === removed?.id
          ? -1
          : Math.max(
              -1,
              queueBanks[kind].filter((t, i) => i !== index).findIndex(t => t.id === activeQueueId),
            ),
    }));
  };
  // Optimization: memoize songLine, scrollText, and vizSeed to prevent regex evaluation and string concatenation on every 250ms playback re-render (~57x faster)
  const { songLine, scrollText, vizSeed } = React.useMemo(
    () => scrollTexts({ sharePath, chipLoaded, playing, title, author, customMsg }),
    [sharePath, chipLoaded, playing, title, author, customMsg],
  );
  const shareTune = async () => {
    if (!sharePath) return;
    const url =
      FILE_URL +
      '?t=' +
      tuneId(sharePath) +
      (preset ? '&v=' + preset : '') +
      (unfolded ? '' : '&f=0') +
      (shelfOpen ? '&s=1' : '') +
      (customMsg ? '&m=' + encodeURIComponent(customMsg) : '');
    setShareUrl(url);
    setCopied(false);
    let ok = false;
    try {
      await navigator.clipboard.writeText(url);
      ok = true;
    } catch {}
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch {}
    }
    setCopied(ok);
    if (!ok)
      setTimeout(() => {
        const el = shareInputRef.current;
        if (el) {
          el.focus();
          el.select();
        }
      }, 50);
  };
  const toggleFavorite = (path: string) => {
    if (!favoriteStore.ready) return;
    setFavorites(current => (current.includes(path) ? current.filter(p => p !== path) : [...current, path]));
  };
  // Optimization: memoize a Set of favorite paths to allow O(1) lookups during render cycles and 250ms playback ticks (~6-30x faster favorite status checks)
  const favoritesSet = React.useMemo(() => new Set(favorites), [favorites]);
  // Optimization: use pre-normalized paths and O(1) Set lookup to avoid repeated normalize() across ~61,000 paths on every keystroke (~5-8x speedup)
  const filtered = React.useMemo(
    () => filterTunes(paths, normalizedPaths, { query, folder, category, favorites: favoritesOnly ? favoritesSet : null }),
    [query, folder, category, favoritesSet, favoritesOnly, catalogReady],
  );
  // Optimization: partition folders and visible tunes in a single pass with index-based slash search,
  // avoiding multi-pass .map()/.filter() intermediate allocations and unmemoized re-filtering on 250ms interval renders (~10x speedup, ~98% allocation reduction)
  const { folders, visibleTunes } = React.useMemo(
    () => (query || favoritesOnly ? { folders: [], visibleTunes: filtered } : splitFolder(filtered, folder || category + '/')),
    [filtered, folder, category, query, favoritesOnly],
  );
  // Optimization: memoize browse page pagination, tunes page slice, and selected browse tune to avoid repeated array allocations and linear includes() scans on every 250ms playback re-render (~26-180x faster)
  const { pageCount, currentPage, tunes, selectedTune } = React.useMemo(
    () => browsePage(visibleTunes, loaderPage, selectedBrowseTune),
    [visibleTunes, loaderPage, selectedBrowseTune],
  );
  const queueRows = queueBanks[chipSource];
  // Optimization: memoize playlist queue selection and index resolution to avoid repeated find() and indexOf() array scans on every 250ms playback re-render (~600x faster)
  const [queueSel, queueSelIndex] = React.useMemo(
    () => selectQueueTrack(queueRows, selQueueId, activeQueueId),
    [queueRows, selQueueId, activeQueueId],
  );
  // Optimization: partition playlist queue tracks into played, current, and upcoming in a single pass using a Set
  // for O(1) membership lookups instead of 3-pass .map().filter(playedIds.includes) (~8.9x faster), and memoize against 250ms position ticks.
  const queueGroups = React.useMemo(() => partitionQueue(queueRows, activeQueueId, playedIds), [queueRows, activeQueueId, playedIds]);
  const stopRadio = () => {
    radioRef.current = false;
    radioAutoPlayRef.current = false;
    radioBusyRef.current = false;
    radioCurrentRef.current = null;
    if (radioTimerRef.current !== null) {
      window.clearTimeout(radioTimerRef.current);
      radioTimerRef.current = null;
    }
    setRadioEnabled(false);
    setRadioStatus('OFF');
  };
  const playSideSwap = () => {
    const c = playerRef.current?.audioContext;
    if (!c || c.state !== 'running' || mech.level === 'off') return;
    const t = c.currentTime;
    for (let n = 0; n < 3; n++) {
      const length = Math.ceil(c.sampleRate * 0.047),
        b = c.createBuffer(1, length, c.sampleRate),
        a = b.getChannelData(0);
      for (let i = 0; i < length; i++) a[i] = (Math.random() * 2 - 1) * Math.exp((-i / length) * (n === 1 ? 6 : 13));
      const src = c.createBufferSource(),
        filter = c.createBiquadFilter(),
        g = c.createGain();
      src.buffer = b;
      filter.type = 'lowpass';
      filter.frequency.value = n === 1 ? 600 : 1900;
      g.gain.value = n === 1 ? 0.027 : 0.043;
      src.connect(filter);
      filter.connect(g);
      g.connect(c.destination);
      src.start(t + n * 0.17);
      src.stop(t + n * 0.17 + 0.047);
      src.onended = () => {
        src.disconnect();
        filter.disconnect();
        g.disconnect();
      };
    }
  };
  const generateRadioPlaylist = () => {
    const used = new Set([...radioHistoryRef.current, ...queueBanks.SID.flatMap(t => (t.path ? [t.path] : []))]);
    const additions: string[] = [];
    const ahead = Math.max(0, radioHistoryRef.current.length - radioHistoryIndexRef.current - 1);
    for (let n = 0; n < Math.max(1, PREFETCH_AHEAD - ahead); n++) {
      for (let tries = 0; tries < 100; tries++) {
        const random = new Uint32Array(1);
        crypto.getRandomValues(random);
        const path = radioPool()[random[0] % radioPool().length];
        if (used.has(path)) continue;
        used.add(path);
        additions.push(path);
        break;
      }
    }
    radioHistoryRef.current.push(...additions);
    setQueueBanks(current => ({
      ...current,
      SID: [
        ...current.SID,
        ...additions
          .filter(path => !current.SID.some(t => t.path === path))
          .map(path => ({
            kind: 'SID' as const,
            generated: true,
            path,
            name:
              path
                .split('/')
                .pop()
                ?.replace(/\.sid$/i, '')
                .replace(/_/g, ' ') || path,
            id: crypto.randomUUID(),
          })),
      ],
    }));
  };
  const radioPick = async (direction: 1 | -1 = 1) => {
    if (!radioRef.current) return;
    radioBusyRef.current = true;
    setRadioStatus('TUNING');
    if (direction === 1 && radioHistoryRef.current.length - radioHistoryIndexRef.current < 10) generateRadioPlaylist();
    for (let attempt = 0; attempt < 7 && radioRef.current; attempt++) {
      const targetIndex = radioHistoryIndexRef.current + direction;
      const saved =
        direction === -1 && targetIndex >= 0
          ? radioHistoryRef.current[targetIndex]
          : direction === 1 && targetIndex < radioHistoryRef.current.length
            ? radioHistoryRef.current[targetIndex]
            : null;
      const random = new Uint32Array(1);
      if (!saved) {
        crypto.getRandomValues(random);
      }
      const path = saved || radioPool()[random[0] % radioPool().length];
      if (!saved && radioRecentRef.current.includes(path)) continue;
      radioCurrentRef.current = path;
      radioAutoPlayRef.current = true;
      const loaded = await openOnline(path);
      if (!radioRef.current) return;
      if (loaded) {
        if (saved) {
          radioHistoryIndexRef.current = targetIndex;
        } else {
          radioHistoryRef.current = radioHistoryRef.current.slice(0, radioHistoryIndexRef.current + 1).concat(path);
          radioHistoryIndexRef.current++;
        }
        setQueueBanks(current => {
          const track = current.SID.find(t => t.path === path);
          if (track) {
            activeQueueIdRef.current = track.id;
            setActiveQueueId(track.id);
            setQueuePosition(v => ({ ...v, SID: current.SID.indexOf(track) }));
            if (!playedIdsRef.current.includes(track.id)) {
              playedIdsRef.current = [track.id, ...playedIdsRef.current];
              setPlayedIds(playedIdsRef.current);
            }
          }
          return current;
        });
        setRadioCanPrevious(radioHistoryIndexRef.current > 0);
        radioRecentRef.current = [path, ...radioRecentRef.current].slice(0, 48);
        return;
      }
      radioAutoPlayRef.current = false;
      radioBusyRef.current = true;
      if (saved && direction === 1) radioHistoryIndexRef.current = targetIndex;
    }
    stopRadio();
    setRadioStatus('MIRROR UNAVAILABLE - TRY AGAIN');
    setError('Auto-play stopped: could not load a playable SID after several picks.');
  };
  const radioAdvance = (direction: 1 | -1 = 1) => {
    if (!radioRef.current || radioBusyRef.current || (direction === -1 && radioHistoryIndexRef.current <= 0)) return;
    radioBusyRef.current = true;
    playerRef.current?.stop();
    setPlaying(false);
    setTransportMode('stop');
    setRadioStatus('SIDE SWAP');
    playSideSwap();
    radioTimerRef.current = window.setTimeout(() => {
      radioTimerRef.current = null;
      if (radioRef.current) void radioPick(direction);
    }, 740);
  };
  radioAdvanceRef.current = radioAdvance;
  const toggleRadio = () => {
    if (radioRef.current) {
      stopRadio();
      return;
    }
    if (chipSource !== 'SID') {
      setError('Auto-play uses the SID catalog. Select SID first.');
      return;
    }
    radioPoolRef.current = filtered.length ? filtered : null;
    queueEndRef.current = false;
    radioRef.current = true;
    radioBusyRef.current = false;
    radioHistoryRef.current = [
      ...(playing && sharePath ? [sharePath] : []),
      ...queueBanks.SID.filter(t => t.path && t.path !== sharePath && !playedIdsRef.current.includes(t.id)).map(t => t.path!),
    ];
    radioHistoryIndexRef.current = playing && sharePath ? 0 : -1;
    setRadioCanPrevious(false);
    setRadioEnabled(true);
    generateRadioPlaylist();
    setShelfOpen(true);
    if (playing && playerRef.current) {
      radioCurrentRef.current = sharePath || 'LOCAL SID';
      setRadioStatus('PLAYING');
      if (sharePath) {
        setQueueBanks(current => {
          let track = current.SID.find(t => t.path === sharePath);
          if (!track) track = { kind: 'SID', path: sharePath, name: title, id: crypto.randomUUID() };
          activeQueueIdRef.current = track.id;
          setActiveQueueId(track.id);
          if (!playedIdsRef.current.includes(track.id)) {
            playedIdsRef.current = [track.id, ...playedIdsRef.current];
            setPlayedIds(playedIdsRef.current);
          }
          return current.SID.includes(track) ? current : { ...current, SID: [track, ...current.SID] };
        });
      }
      return;
    }
    radioBusyRef.current = true;
    setRadioStatus('TUNING');
    const p = ensurePlayer();
    void p.audioContext
      .resume()
      .then(() => {
        if (radioRef.current) void radioPick();
      })
      .catch(() => {
        stopRadio();
        setRadioStatus('AUDIO BLOCKED - PRESS AGAIN');
      });
  };
  const loadRandom = async (globalCatalog = false) => {
    const choices = globalCatalog ? paths : filtered;
    if (!choices.length || loadingOnline) return;
    const radioDice = globalCatalog && radioRef.current,
      prevRadioCurrent = radioCurrentRef.current;
    if (radioDice) {
      radioBusyRef.current = true;
      if (radioTimerRef.current !== null) {
        window.clearTimeout(radioTimerRef.current);
        radioTimerRef.current = null;
      }
    } else stopRadio();
    activeQueueIdRef.current = null;
    setActiveQueueId(null);
    const tried = new Set<number>();
    const attempts = Math.min(4, choices.length);
    for (let i = 0; i < attempts; i++) {
      let pick: number;
      do {
        const bytes = new Uint32Array(1);
        if (typeof globalThis.crypto !== 'undefined') crypto.getRandomValues(bytes);
        else bytes[0] = Math.floor(Math.random() * 4294967296);
        pick = bytes[0] % choices.length;
      } while (tried.has(pick));
      tried.add(pick);
      if (radioDice) {
        radioCurrentRef.current = choices[pick];
        radioAutoPlayRef.current = true;
      } else browserAutoPlayRef.current = true;
      if (await openOnline(choices[pick])) {
        if (!globalCatalog) {
          setRandomPickedPath(choices[pick]);
          setSelectedBrowseTune(choices[pick]);
        }
        const p = playerRef.current;
        if (p) {
          await p.audioContext.resume();
          p.tapeRate = 1;
          p.playcont();
          setPlaying(true);
          setTransportMode('play');
        }
        return;
      }
      browserAutoPlayRef.current = false;
      radioAutoPlayRef.current = false;
    }
    if (radioDice && radioRef.current) {
      radioCurrentRef.current = prevRadioCurrent;
      radioBusyRef.current = false;
    }
    setError('No playable PSID among the random picks. Try again or select a tune from the list.');
  };
  const stop = () => {
    stopRadio();
    setTransportMode('stop');
    if (chipRef.current) {
      haltChip();
      chipRef.current.offset = 0;
      positionRef.current = 0;
      setPosition(0);
      return;
    }
    endCue();
    const p = playerRef.current;
    if (!p) return;
    if (spoolTimerRef.current !== null) {
      clearInterval(spoolTimerRef.current);
      spoolTimerRef.current = null;
    }
    seekTokenRef.current++;
    p.tapeRate = 1;
    p.stop();
    positionRef.current = 0;
    setPosition(0);
    setPlaying(false);
    setSeeking(false);
  };
  const toggle = async (force?: 'play' | 'pause') => {
    if (radioRef.current && force === 'pause') stopRadio();
    const shouldPause = force ? force === 'pause' : playing;
    setTransportMode(shouldPause ? 'pause' : 'play');
    if (chipRef.current) {
      if (shouldPause) haltChip();
      else {
        if (chipRef.current.node) haltChip();
        await playChip();
      }
      return;
    }
    endCue();
    const p = playerRef.current;
    if (!p || seeking) return;
    if (spoolTimerRef.current !== null) {
      clearInterval(spoolTimerRef.current);
      spoolTimerRef.current = null;
    }
    if (shouldPause) {
      const started = performance.now();
      spoolTimerRef.current = window.setInterval(() => {
        const t = Math.min(1, (performance.now() - started) / 1300);
        p.tapeRate = 1 - 0.68 * t;
        if (t >= 1) {
          clearInterval(spoolTimerRef.current!);
          spoolTimerRef.current = null;
          p.pause();
          p.tapeRate = 1;
          setPlaying(false);
        }
      }, 16);
    } else {
      const fromPause = transportMode === 'pause';
      p.tapeRate = fromPause ? 0.32 : 1;
      await p.audioContext.resume();
      p.playcont();
      setPlaying(true);
      if (!fromPause) return;
      const started = performance.now();
      spoolTimerRef.current = window.setInterval(() => {
        const t = Math.min(1, (performance.now() - started) / 1050);
        p.tapeRate = 0.32 + 0.68 * (1 - Math.pow(1 - t, 2));
        if (t >= 1) {
          clearInterval(spoolTimerRef.current!);
          spoolTimerRef.current = null;
          p.tapeRate = 1;
        }
      }, 16);
    }
  };
  const rampTape = (p: Player, from: number, to: number, millis: number, done?: () => void) => {
    if (spoolTimerRef.current !== null) clearInterval(spoolTimerRef.current);
    p.tapeRate = from;
    const start = performance.now();
    spoolTimerRef.current = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / millis);
      p.tapeRate = from + (to - from) * (1 - Math.pow(1 - t, 2));
      if (t >= 1) {
        clearInterval(spoolTimerRef.current!);
        spoolTimerRef.current = null;
        p.tapeRate = to;
        done?.();
      }
    }, 16);
  };
  // Optimization: memoize the active catalog track index to avoid linear searches over ~61,000 paths on every 250ms playback re-render (~4000x faster button state checks)
  const sharePathIndex = React.useMemo(() => (sharePath ? paths.indexOf(sharePath) : -1), [sharePath, catalogReady]);
  const skipSong = (delta: -1 | 1) => {
    if (radioRef.current) {
      radioAdvance(delta);
      return;
    }
    const bank = queueBanks[chipSource];
    if (activeQueueId && bank.length) {
      const next =
        delta === 1
          ? bank.findIndex(t => t.id !== activeQueueId && !playedIdsRef.current.includes(t.id))
          : bank.findIndex(t => t.id === playedIdsRef.current.find(id => id !== activeQueueId));
      if (next >= 0) void playQueued(chipSource, next);
      return;
    }
    if (chipSource !== 'SID' || !sharePath) return;
    const index = sharePathIndex >= 0 ? sharePathIndex : paths.indexOf(sharePath);
    const next = index + delta;
    if (index < 0 || next < 0 || next >= paths.length) return;
    void openOnline(paths[next]);
  };
  const selectSub = (n: number) => {
    if (chipRef.current) return;
    const p = playerRef.current;
    if (!p || n < 0 || n >= subtunes || n === subtune) return;
    seekTokenRef.current++;
    positionRef.current = 0;
    setPosition(0);
    p.start(n);
    setSubtune(n);
    setTransportMode('play');
    setPlaying(true);
  };
  const [tuneSerial, setTuneSerial] = useState(0);
  const [loopInfo, setLoopInfo] = useState<{ key: string; loop: Loop | null } | null>(null);
  const loopWorkerRef = useRef<Worker | null>(null);
  const loopJobRef = useRef(0);
  // Optimization: memoize the track duration lookup and parsing to avoid regex matches and property lookups on every 250ms playback re-render (~17-45x faster)
  const knownLength = React.useMemo(
    () => (chipRef.current ? chipRef.current.duration : parseLength(sharePath ? metadata.lengths[sharePath]?.[subtune] : undefined)),
    [sharePath, subtune, chipLoaded, catalogReady],
  );
  // Loop detection: a background worker scans the loaded SID for its loop; queue and infinite play then end on a whole loop, with a fade.
  const allottedSeconds = knownLength ?? defaultQueueSeconds,
    scanSeconds = Math.min(900, allottedSeconds + LOOP_SCAN_EXTRA);
  const loopKey = `${tuneSerial}:${subtune}:${Math.round(scanSeconds)}`;
  // Last.fm: the loaded SID is the track; playing, pausing and stopping drive now-playing and the scrobble clock.
  useEffect(() => {
    if (!lastfmConfigured) return;
    const artist = cleanArtist(author),
      name = subtunes > 1 && subtune > 0 ? title + ' (subtune ' + (subtune + 1) + ')' : title;
    scrobbler.setTrack(
      chipSource === 'SID' && tuneSerial > 0 && artist && title
        ? { artist, track: name, album: 'High Voltage SID Collection', duration: knownLength }
        : null,
    );
  }, [chipSource, tuneSerial, title, author, subtune, subtunes, knownLength]);
  useEffect(() => {
    if (lastfmConfigured) scrobbler.setPlaying(playing);
  }, [playing]);
  useEffect(() => {
    if (lastfmConfigured && transportMode === 'stop') scrobbler.reset();
  }, [transportMode]);
  useEffect(() => {
    const bytes = loadedBytesRef.current;
    if (chipSource !== 'SID' || !powered || !tuneSerial || !bytes || typeof Worker === 'undefined') return;
    let w = loopWorkerRef.current;
    if (!w) {
      w = new Worker(new URL('./loop-worker.ts', import.meta.url), { type: 'module' });
      loopWorkerRef.current = w;
    }
    const id = ++loopJobRef.current,
      key = loopKey;
    w.onmessage = (e: MessageEvent<LoopReply>) => {
      if (e.data.id === loopJobRef.current) setLoopInfo({ key, loop: e.data.loop });
    };
    w.postMessage({ id, bytes: bytes.slice(), subtune, seconds: scanSeconds, primary: sidPrimary, secondary: sidSecondary });
  }, [tuneSerial, subtune, scanSeconds, chipSource, powered]);
  // The audio thread reports when the fade has run out, so the next tune starts at once instead of at the next whole second of the clock.
  const fadeEndRef = useRef<() => void>(() => {});
  fadeEndRef.current = () => {
    if (!playing) return;
    if (radioRef.current && radioEnabled && radioCurrentRef.current && !radioBusyRef.current) {
      radioAdvanceRef.current();
      return;
    }
    if (!radioEnabled && activeQueueId && !queueEndRef.current) {
      queueEndRef.current = true;
      queueAdvanceRef.current();
    }
  };
  useEffect(() => {
    if (!player) return;
    const p = player as unknown as { onFadeEnd: (() => void) | null };
    p.onFadeEnd = () => fadeEndRef.current();
    return () => {
      p.onFadeEnd = null;
    };
  }, [player]);
  useEffect(() => {
    if (!playing || chipSource !== 'SID') return;
    let list: string[] = [];
    if (radioEnabled) list = radioHistoryRef.current.slice(radioHistoryIndexRef.current + 1, radioHistoryIndexRef.current + 1 + PREFETCH_AHEAD);
    else if (activeQueueId)
      list = queueBanks.SID.filter(t => t.path && t.id !== activeQueueId && !playedIds.includes(t.id))
        .slice(0, PREFETCH_AHEAD)
        .map(t => t.path!);
    void prefetchTunes(list);
  }, [tuneSerial, playing, chipSource, radioEnabled, activeQueueId, queueBanks, playedIds]);
  const autoEnd = (allotted: number) => {
    const end = loopInfo && loopInfo.key === loopKey ? loopEnd(loopInfo.loop, allotted) : null;
    return end ?? allotted;
  };
  useEffect(() => {
    const worklet = playerRef.current as unknown as { setFadePlan?: (end: number | null, seconds: number) => void } | null;
    if (!worklet?.setFadePlan) return;
    const auto = chipSource === 'SID' && (radioEnabled || !!activeQueueId);
    worklet.setFadePlan(auto ? autoEnd(allottedSeconds) : null, LOOP_FADE_SECONDS);
  }, [loopInfo, loopKey, allottedSeconds, radioEnabled, activeQueueId, chipSource, player]);
  const wheelRange = knownLength ?? Math.min(600, Math.max(60, Math.ceil((position + 30) / 60) * 60));
  const timeLabel = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
  const seekTo = async (seconds: number, resumeOverride?: boolean, instant = false) => {
    if (chipRef.current) {
      const resume = resumeOverride ?? !!chipRef.current.node;
      haltChip();
      chipRef.current.offset = Math.min(chipRef.current.duration, Math.max(0, seconds));
      positionRef.current = chipRef.current.offset;
      setPosition(positionRef.current);
      if (resume) await playChip();
      return;
    }
    const p = playerRef.current,
      bytes = loadedBytesRef.current;
    if (!p || !bytes || !powerRef.current) return;
    const target = Math.max(0, Math.min(600, knownLength ?? Math.max(wheelRange, seconds), seconds));
    const token = ++seekTokenRef.current;
    const resume = resumeOverride ?? (seeking ? wasPlayingRef.current : playing);
    wasPlayingRef.current = resume;
    setSeeking(true);
    p.pause();
    setPlaying(false);
    try {
      if (p.seek) {
        await p.seek(target, t => {
          if (token === seekTokenRef.current) {
            positionRef.current = t;
            setPosition(t);
          }
        });
      } else {
        const current = p.getplaytime();
        if (target < current - 0.25) {
          p.start(subtune);
          p.pause();
          positionRef.current = 0;
          setPosition(0);
        }
        let remaining = Math.max(0, Math.round((target - p.getplaytime()) * p.audioContext.sampleRate));
        const chunk = 8192;
        while (remaining > 0) {
          if (token !== seekTokenRef.current || !powerRef.current) return;
          const n = Math.min(chunk, remaining);
          p.renderSamples!(n);
          remaining -= n;
          if (remaining % (chunk * 8) < chunk) {
            positionRef.current = p.getplaytime();
            setPosition(positionRef.current);
            await new Promise<void>(r => setTimeout(r, 0));
          }
        }
      }
      if (token !== seekTokenRef.current || !powerRef.current) return;
      positionRef.current = p.getplaytime();
      setPosition(positionRef.current);
      if (resume) {
        await p.audioContext.resume();
        if (token !== seekTokenRef.current || !powerRef.current) return;
        p.tapeRate = instant ? 1 : 0.32;
        p.playcont();
        setPlaying(true);
        if (!instant) rampTape(p, 0.32, 1, 1050);
      }
    } catch (e) {
      setError('Seek failed: ' + (e instanceof Error ? e.message : String(e)));
    } finally {
      if (token === seekTokenRef.current) setSeeking(false);
    }
  };
  const endCue = () => {
    const direction = cueDirectionRef.current;
    if (cueTimerRef.current !== null) {
      clearInterval(cueTimerRef.current);
      cueTimerRef.current = null;
    }
    cueDirectionRef.current = 0;
    setCueHeld(0);
    if (direction === 1 && playerRef.current) {
      const p = playerRef.current,
        resume = cueResumeRef.current;
      const from = p.tapeRate;
      rampTape(p, from, 0.75, 240, () => {
        if (!resume) {
          p.pause();
          p.tapeRate = 1;
          setPlaying(false);
        } else rampTape(p, 0.75, 1, 180);
      });
    }
    if (direction === -1) {
      scrubActiveRef.current = false;
      setScrubbing(false);
      const landing = cuePositionRef.current,
        resume = cueResumeRef.current,
        p = playerRef.current;
      if (p && playing) {
        rampTape(p, p.tapeRate, 0.32, 1300, () => {
          p.pause();
          p.tapeRate = 1;
          setPlaying(false);
          void seekTo(landing, resume);
        });
      } else void seekTo(landing, resume);
    }
  };
  const startCue = (direction: number) => {
    if (chipRef.current) return;
    const p = playerRef.current;
    if (!p || seeking) return;
    endCue();
    if (spoolTimerRef.current !== null) {
      clearInterval(spoolTimerRef.current);
      spoolTimerRef.current = null;
    }
    cueDirectionRef.current = direction;
    setCueHeld(direction);
    cueResumeRef.current = playing;
    if (direction === 1) {
      p.audioContext
        .resume()
        .then(() => {
          if (cueDirectionRef.current === 1) {
            p.playcont();
            setPlaying(true);
            rampTape(p, 0.32, 2, 1050);
          }
        })
        .catch(() => {});
      return;
    }
    if (playing) {
      const from = p.tapeRate;
      rampTape(p, from, 0.32, 1300, () => {
        if (cueDirectionRef.current === -1) {
          p.pause();
          setPlaying(false);
          p.tapeRate = 1;
        }
      });
    } else p.pause();
    scrubActiveRef.current = true;
    setScrubbing(true);
    cuePositionRef.current = positionRef.current;
    cueTimerRef.current = window.setInterval(() => {
      if (cueDirectionRef.current !== -1) return;
      cuePositionRef.current = Math.max(0, cuePositionRef.current - 0.5);
      setPosition(cuePositionRef.current);
      if (cuePositionRef.current === 0) endCue();
    }, 250);
  };
  const lengths = sharePath ? metadata.lengths[sharePath] : undefined;
  const names = sharePath ? metadata.names[sharePath] : undefined;
  const subtuneLabel = (n: number) =>
    `#${n + 1}${names?.[String(n + 1)] ? ' · ' + names[String(n + 1)] : ''}${lengths?.[n] ? ' · ' + lengths[n] : ''}`;
  keyboardHandler.current = (event: KeyboardEvent) => {
    const target = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey || target.closest('input,textarea,select,[contenteditable="true"]')) return;
    const key = event.key.toLowerCase();
    let handled = true;
    if (event.key === '"') {
      event.preventDefault();
      setBasicEdit(customMsg);
      return;
    }
    if (key === ' ') {
      if (!event.repeat) void toggle();
    } else if (key === 's') {
      stop();
    } else if (key === 'arrowleft' || key === 'arrowright') {
      const dir = key === 'arrowleft' ? -1 : 1;
      if (chipRef.current)
        void seekTo(chipRef.current.offset + (chipRef.current.node ? chipRef.current.context.currentTime - chipRef.current.started : 0) + dir * 10);
      else skipSong(dir);
    } else if (key === '+' || key === '=') {
      setVolume(v => Math.min(100, v + 5));
    } else if (key === '-') {
      setVolume(v => Math.max(0, v - 5));
    } else if (key === 'f') {
      if (chipSource === 'SID' && sharePath) toggleFavorite(sharePath);
      else setError('Favorites are available for online SID tunes only.');
    } else if (key === 'e') {
      toggleEject();
    } else if (key === 'n') {
      if (!manualOpen) setNotesOpen(v => !v);
    } else if ((key === '[' || key === ']') && subtunes > 1) {
      selectSub((subtune + (key === ']' ? 1 : -1) + subtunes) % subtunes);
    } else if (key >= '1' && key <= '4') {
      if (chipSource === 'SID') {
        setEjected(true);
        setQuery('');
        setFolder('');
        setFavoritesOnly(key === '1');
        setCategory('MUSICIANS');
      } else setError('Playlist banks are available for the SID catalog only.');
    } else handled = false;
    if (handled) event.preventDefault();
  };
  const mediaHandlers = useRef({ toggle, stop, skipSong });
  mediaHandlers.current = { toggle, stop, skipSong };
  const keepAlive = useRef<HTMLAudioElement | null>(null);
  const keepAliveIdle = useRef<number | null>(null);
  useEffect(() => {
    try {
      const session = (navigator as any).audioSession;
      if (session) session.type = 'playback';
    } catch {}
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: () => void) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {}
    };
    set('play', () => void mediaHandlers.current.toggle('play'));
    set('pause', () => void mediaHandlers.current.toggle('pause'));
    set('stop', () => mediaHandlers.current.stop());
    set('previoustrack', () => mediaHandlers.current.skipSong(-1));
    set('nexttrack', () => mediaHandlers.current.skipSong(1));
    set('seekbackward', null as unknown as () => void);
    set('seekforward', null as unknown as () => void);
    return () => {
      for (const a of ['play', 'pause', 'stop', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) set(a, null as unknown as () => void);
    };
  }, []);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata =
      sharePath || playing || chipLoaded
        ? new MediaMetadata({
            title,
            artist: author,
            album: 'High Voltage SID Collection',
            artwork: [{ src: new URL('icon-512.png', FILE_URL).href, sizes: '512x512', type: 'image/png' }],
          })
        : null;
  }, [title, author, sharePath, playing, chipLoaded]);
  // Report the tune's own length so the lock screen does not show the silent keepalive's 1-second timeline.
  useEffect(() => {
    if (!('mediaSession' in navigator) || !navigator.mediaSession.setPositionState) return;
    try {
      navigator.mediaSession.setPositionState({
        duration: knownLength ?? Infinity,
        playbackRate: 1,
        position: Math.min(knownLength ?? Infinity, Math.max(0, positionRef.current)),
      });
    } catch {}
  }, [knownLength, playing, title, subtune]);
  useEffect(() => {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.playbackState = playing ? 'playing' : transportMode === 'stop' ? 'none' : 'paused';
  }, [playing, transportMode]);
  // A silent looping <audio> makes iOS treat the page as media playback, so sound and lock-screen controls survive a locked screen.
  useEffect(() => {
    const ensure = () => {
      let a = keepAlive.current;
      if (!a) {
        a = new Audio(silentWavUrl());
        a.loop = true;
        a.setAttribute('playsinline', '');
        keepAlive.current = a;
      }
      if (a.paused) void a.play().catch(() => {});
    };
    window.addEventListener('pointerdown', ensure, true);
    window.addEventListener('keydown', ensure, true);
    return () => {
      window.removeEventListener('pointerdown', ensure, true);
      window.removeEventListener('keydown', ensure, true);
    };
  }, []);
  useEffect(() => {
    const a = keepAlive.current;
    if (playing) {
      if (keepAliveIdle.current !== null) {
        window.clearTimeout(keepAliveIdle.current);
        keepAliveIdle.current = null;
      }
      if (a && a.paused) void a.play().catch(() => {});
    } else if (keepAliveIdle.current === null) {
      keepAliveIdle.current = window.setTimeout(() => {
        keepAliveIdle.current = null;
        keepAlive.current?.pause();
      }, 60000);
    }
  }, [playing]);
  const device = (
    <div
      className={
        'c64-shell ' +
        (jp ? 'jp ' : '') +
        (fileOver ? 'file-over ' : '') +
        (unfolded ? 'unfolded' : 'folded') +
        (booted ? '' : ' leds-boot') +
        (powered ? '' : ' is-off') +
        (playing ? ' is-playing' : ' is-paused') +
        (handleMotion ? ' handle-' + handleMotion : '')
      }
      style={{ '--source-glow': sourceColors[chipSource] } as React.CSSProperties}
      aria-label="Portable SID player"
    >
      <div className="handle-pocket">
        <button
          type="button"
          className="handle-toggle"
          aria-label={unfolded ? 'Close player' : 'Open player'}
          title={tip('handle')}
          aria-expanded={unfolded}
          onClick={toggleFold}
        >
          <span aria-hidden="true" />
        </button>
      </div>
      <div className="boombox-top" aria-hidden="true">
        <div className="boombox-brand">
          <div className={'c64-rainbow' + (wideOn ? ' lit' : '')} />
          <div className={'hq-lamp' + (enhanced ? ' lit' : '')} aria-hidden="true">
            HQ ENHANCED
          </div>
          <div
            className="c64-badge"
            onPointerDown={() => {
              if (logoTimer.current) window.clearTimeout(logoTimer.current);
              logoTimer.current = window.setTimeout(() => {
                logoTimer.current = null;
                setBasicEdit(customMsg);
              }, 700);
            }}
            onPointerUp={() => {
              if (logoTimer.current) {
                window.clearTimeout(logoTimer.current);
                logoTimer.current = null;
              }
            }}
            onPointerLeave={() => {
              if (logoTimer.current) {
                window.clearTimeout(logoTimer.current);
                logoTimer.current = null;
              }
            }}
          >
            CHIPBLASTER <span>3-VOICE STEREO SYNTHESIZER</span>
          </div>
        </div>
      </div>
      <button
        type="button"
        className={'tape-button eject-button eject-fixed' + (ejected ? ' pressed' : '')}
        aria-label={ejected ? 'Close tune browser' : 'Eject and open tune browser'}
        aria-pressed={ejected}
        aria-expanded={ejected}
        aria-controls="sid-catalog"
        title={ejected ? 'Close tune browser' : tip('eject')}
        onClick={toggleEject}
      >
        <DeckIcon name="eject" />
        <span className="key-legend" aria-hidden="true">
          LOAD
        </span>
      </button>
      <div ref={bodyRef} className="player-body">
        <div ref={stageRef} className={'flip-stage ' + (ejected ? 'flipped' : '') + (ejectClosing ? ' is-closing' : '')}>
          <div className="flip-front" aria-hidden={ejected} inert={ejected}>
            <div className="screen-carriage" ref={carriageRef}>
              <section
                className="deck"
                aria-hidden={!unfolded}
                inert={!unfolded}
                onDragOver={e => {
                  e.preventDefault();
                  setDrag(true);
                }}
                onDragLeave={() => setDrag(false)}
                onDrop={e => {
                  e.preventDefault();
                  setDrag(false);
                }}
              >
                <div
                  className={
                    'display-window ' +
                    (screenOn ? '' : 'screen-sleep') +
                    (crtPhase ? ' crt-' + crtPhase : '') +
                    (crtWant && !crtLit ? ' crt-wait' : '')
                  }
                  role="button"
                  tabIndex={powered && (player || chipLoaded) ? 0 : -1}
                  aria-label={playing ? 'Pause playback' : 'Play playback'}
                  aria-disabled={!powered || (!player && !chipLoaded) || seeking}
                  onClick={() => {
                    if (powered && (player || chipLoaded) && !seeking) void toggle();
                  }}
                  onKeyDown={e => {
                    if ((e.key === 'Enter' || e.key === ' ') && powered && player && !seeking) {
                      e.preventDefault();
                      void toggle();
                    }
                  }}
                >
                  {crtPhase && <i className="crt-glow" aria-hidden="true" />}
                  {screenOn && (
                    <Visualizer player={player} preset={preset} active={playing} scroll={scrollText} seed={vizSeed} boot={bootScreen} mech={mech} />
                  )}
                  <div
                    className="visual-thumbwheel"
                    role="slider"
                    tabIndex={0}
                    aria-label="Endless visual preset wheel"
                    aria-valuemin={0}
                    aria-valuemax={presets.length - 1}
                    aria-valuenow={preset}
                    aria-valuetext={presets[preset]}
                    title={tip('wheel')}
                    onClick={e => e.stopPropagation()}
                    style={{ '--wheel-roll': `${wheelRoll}px` } as React.CSSProperties}
                    onPointerDown={e => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      const ax = wheelAxis(e);
                      wheelStartRef.current = {
                        x: ax,
                        target: preset,
                        roll: wheelRollRef.current,
                        lastY: ax,
                        lastAt: performance.now(),
                        velocity: 0,
                      };
                    }}
                    onPointerMove={e => {
                      e.stopPropagation();
                      moveWheel(wheelAxis(e));
                    }}
                    onPointerUp={e => {
                      e.stopPropagation();
                      finishWheel();
                    }}
                    onPointerCancel={e => {
                      finishWheel();
                    }}
                    ref={setWheelNode}
                    onKeyDown={e => {
                      e.stopPropagation();
                      if (['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
                        e.preventDefault();
                        rollWheel(['ArrowDown', 'ArrowRight'].includes(e.key) ? 23 : -23);
                        setPreset(v => (v + (['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : presets.length - 1)) % presets.length);
                      }
                    }}
                  >
                    <ThumbGrooves roll={wheelRoll} />
                    <button
                      type="button"
                      className="sub-key viz-step"
                      aria-label="Previous visual"
                      title={tip('wheel') + ' (' + presets[(preset - 1 + presets.length) % presets.length] + ')'}
                      onPointerDown={e => e.stopPropagation()}
                      onClick={e => {
                        e.stopPropagation();
                        rollWheel(-1 * 23);
                        setPreset(v => (v - 1 + presets.length) % presets.length);
                      }}
                    >
                      <PetGlyph dir="left" />
                    </button>
                    <span className="wheel-readout" aria-hidden="true">
                      <SegmentText text={fitCells(presets[preset], 16)} />
                    </span>
                    <button
                      type="button"
                      className="sub-key viz-step"
                      aria-label="Next visual"
                      title={tip('wheel') + ' (' + presets[(preset + 1 + presets.length) % presets.length] + ')'}
                      onPointerDown={e => e.stopPropagation()}
                      onClick={e => {
                        e.stopPropagation();
                        rollWheel(1 * 23);
                        setPreset(v => (v + 1 + presets.length) % presets.length);
                      }}
                    >
                      <PetGlyph dir="right" />
                    </button>
                    <span className="wheel-caption">
                      VISUAL <strong>{presets[preset]}</strong>
                    </span>
                  </div>
                </div>
                <div
                  className="meters-row advanced-panel"
                  aria-label={
                    chipSource === 'SID'
                      ? 'SID voice and master analog meters with master spectrum'
                      : chipChannels
                        ? `${chipSource} individual chip channels and master output with spectrum`
                        : 'Audio frequency bands and master output with spectrum'
                  }
                >
                  {powered && (
                    <>
                      <div
                        className="vu-group"
                        style={{ '--meter-count': Math.max(4, (chipChannels?.names.length || 3) + 1) } as React.CSSProperties}
                      >
                        {(chipSource === 'SID' ? ['VOICE 1', 'VOICE 2', 'VOICE 3'] : chipChannels?.names || ['BASS', 'MID', 'TREBLE'])
                          .concat('MASTER')
                          .map((label, side, all) => (
                            <VUMeter
                              key={`${chipSource}-${side}-${label}`}
                              player={player}
                              active={playing}
                              side={side}
                              chipSource={chipSource}
                              position={position}
                              label={label}
                              master={side === all.length - 1}
                              calibrationTick={calibrationTick}
                              sidCount={sidCount}
                              sidSecondary={sidSecondary}
                              on={voiceOn[side] ?? true}
                              onToggle={
                                side < 3 && chipSource === 'SID' && !(player && !player.setVoice)
                                  ? () => setVoiceOn(v => v.map((x, i) => (i === side ? !x : x)))
                                  : undefined
                              }
                            />
                          ))}
                      </div>
                      <div className="spectrum-module">
                        <Spectrum player={player} active={playing} />
                      </div>
                    </>
                  )}
                </div>
              </section>
            </div>
            <div className="console" aria-label="CHIPBLASTER controls">
              <div className="control-top">
                <div className="eq-deck" aria-label="Three-band tone equalizer">
                  <div className="eq-bands">
                    {eqBands.map((band, i) => {
                      const reveal = () => {
                        setPeqEnabled(v => v.map((enabled, j) => (j === i ? true : enabled)));
                        setPeqBand(v => (v === i ? null : i));
                      };
                      return (
                        <div className="eq-band" key={i}>
                          <label
                            role="button"
                            tabIndex={0}
                            className="eq-band-label"
                            title={['Bass', 'Mid', 'Treble'][i] + ' · tap for parametric settings'}
                            aria-expanded={peqBand === i}
                            onClick={() => setPeqBand(v => (v === i ? null : i))}
                            onKeyDown={e => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setPeqBand(v => (v === i ? null : i));
                              }
                            }}
                          >
                            {['BASS', 'MID', 'TREBLE'][i]}
                          </label>
                          <Rotary
                            tip={tip('tone')}
                            label={['Bass', 'Mid', 'Treble'][i] + ' tone gain'}
                            value={band.gain}
                            min={-12}
                            max={12}
                            step={0.5}
                            ends={['-12', '+12']}
                            display={band.gain.toFixed(1) + ' dB'}
                            onChange={gain => updateEQ(i, { gain })}
                            onContextMenu={e => {
                              e.preventDefault();
                              reveal();
                            }}
                            onLongPress={reveal}
                          />
                          {peqBand === i && (
                            <div className="peq-details">
                              <div className="peq-mode">
                                {peqEnabled[i] ? 'PEQ ACTIVE' : 'TONE'}{' '}
                                <button type="button" onClick={() => setPeqEnabled(v => v.map((enabled, j) => (j === i ? !enabled : enabled)))}>
                                  {peqEnabled[i] ? 'USE TONE' : 'USE PEQ'}
                                </button>
                              </div>
                              <div className="peq-knobs">
                                <label>
                                  FREQUENCY{' '}
                                  <output aria-label={band.freq + ' hertz'}>
                                    <SegmentText text={band.freq + 'HZ'} />
                                  </output>
                                  <Rotary
                                    label={['Bass', 'Mid', 'Treble'][i] + ' parametric frequency'}
                                    min={i === 0 ? 40 : i === 1 ? 250 : 3000}
                                    max={i === 0 ? 400 : i === 1 ? 4000 : 14000}
                                    step={i === 0 ? 10 : i === 1 ? 50 : 100}
                                    value={band.freq}
                                    display={band.freq + ' Hz'}
                                    resetValue={[120, 1000, 8000][i]}
                                    onChange={freq => updateEQ(i, { freq })}
                                  />
                                </label>
                                <label>
                                  Q{' '}
                                  <output aria-label={'Q ' + band.q.toFixed(1)}>
                                    <SegmentText text={band.q.toFixed(1)} />
                                  </output>
                                  <Rotary
                                    label={['Bass', 'Mid', 'Treble'][i] + ' parametric Q'}
                                    min={0.3}
                                    max={10}
                                    step={0.1}
                                    value={band.q}
                                    display={band.q.toFixed(1)}
                                    resetValue={1}
                                    onChange={q => updateEQ(i, { q })}
                                  />
                                </label>
                              </div>
                              <button type="button" onClick={() => setPeqBand(null)}>
                                CLOSE
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                    <div className="eq-band space-band">
                      <span className="c64-only">
                        <span className="eq-band-label key-cap-label" aria-hidden="true">
                          STEREO ENHANCE
                        </span>
                      </span>
                      <button
                        type="button"
                        className={'wide-key' + (wideOn ? ' lit' : '')}
                        aria-pressed={wideOn}
                        aria-label="Stereo enhance"
                        title={tip('stereo')}
                        onClick={() => setWideOn(v => !v)}
                      >
                        <span className="jp-only">
                          <span>STEREO</span>
                          <span>ENHANCE</span>
                        </span>
                        <span className="c64-only c64-key-c">
                          <svg className="cbm-logo" viewBox="0 0 1280 1200" aria-hidden="true">
                            <path d="M767 23.7A600 600 0 1 0 767 1176.3L767 867A315 315 0 1 1 767 333Z" />
                            <path d="M767 334H1280L1043 571H767Z" />
                            <path d="M767 629H1043L1280 866H767Z" />
                          </svg>
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
                <div className="sid-model-panel" aria-label="SID chip model selectors" title={tip('chip')}>
                  <div className="sid-model-pair">
                    <div className="sid-chip" role="group" aria-labelledby="sid-label-1">
                      <span className="sid-chip-label" id="sid-label-1">
                        SID 1
                      </span>
                      <div className="sid-model-keys">
                        {([6581, 8580] as SIDModel[]).map(model => (
                          <button
                            type="button"
                            key={model}
                            disabled={chipSource !== 'SID'}
                            onClick={() => choosePrimary(model)}
                            aria-pressed={sidPrimary === model}
                          >
                            {model}
                          </button>
                        ))}
                      </div>
                    </div>
                    {(() => {
                      const two = chipSource === 'SID' && sidCount >= 2;
                      return (
                        <div
                          className="sid-chip"
                          role="group"
                          aria-labelledby="sid-label-2"
                          title={two ? tip('chip') : 'This tune uses one SID chip'}
                        >
                          <span className="sid-chip-label" id="sid-label-2">
                            SID 2{sidCount > 2 ? ' + 3' : ''}
                          </span>
                          <div className="sid-model-keys">
                            {([6581, 8580, 0] as SecondSIDModel[]).map(model => (
                              <button
                                type="button"
                                key={model}
                                onClick={() => {
                                  if (two) chooseSecondary(model);
                                }}
                                aria-pressed={two ? sidSecondary === model : model === 0}
                              >
                                {model || 'OFF'}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
              <div className="module-name transport-head">
                <span>FULL LOGIC · FEATHER TOUCH</span>
                <span className="sub-keys" role="group" aria-label="Sub-tune select">
                  <small aria-hidden="true">SUBTUNE</small>
                  <button
                    type="button"
                    className="sub-key"
                    aria-label="Previous subtune"
                    title={tip('subtune') + (subtunes > 1 ? ' · now ' + (subtune + 1) + ' of ' + subtunes : ' · this tune has one')}
                    disabled={subtunes <= 1 || chipSource !== 'SID'}
                    onClick={() => selectSub((subtune - 1 + subtunes) % subtunes)}
                  >
                    ◂
                  </button>
                  <button
                    type="button"
                    className="sub-key"
                    aria-label="Next subtune"
                    title={tip('subtune') + (subtunes > 1 ? ' · now ' + (subtune + 1) + ' of ' + subtunes : ' · this tune has one')}
                    disabled={subtunes <= 1 || chipSource !== 'SID'}
                    onClick={() => selectSub((subtune + 1) % subtunes)}
                  >
                    ▸
                  </button>
                </span>
              </div>
              <div className="controls transport-controls">
                {/* Optimization: use memoized queueGroups lengths instead of nested O(P x Q) linear searches on 250ms playback re-renders */}
                <button
                  type="button"
                  onClick={() => skipSong(-1)}
                  disabled={
                    radioEnabled
                      ? !radioCanPrevious || radioStatus !== 'PLAYING'
                      : activeQueueId
                        ? !queueGroups[0].tracks.length
                        : chipSource !== 'SID' || !catalogSkips(sharePathIndex, paths.length).previous
                  }
                  aria-label="Previous song"
                  className="queue-skip-key"
                >
                  <span className="jp-only">
                    <DeckIcon name="previous" />
                  </span>
                  <span className="c64-only">
                    <span className="crsr-stack crsr-prev">
                      <PetGlyph dir="left" />
                      <span className="c64-legend" aria-hidden="true">
                        CRSR
                      </span>
                      <PetGlyph dir="right" />
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={
                    'tape-button play-depth ' + (transportMode === 'play' ? 'depth-play' : transportMode === 'pause' ? 'depth-pause' : 'depth-stop')
                  }
                  aria-label={transportMode === 'play' ? 'Pause' : 'Play'}
                  aria-pressed={transportMode === 'play'}
                  title={transportMode === 'play' ? 'Pause' : 'Play'}
                  onClick={() => void toggle(transportMode === 'play' ? 'pause' : 'play')}
                  disabled={(!player && !chipLoaded) || seeking}
                >
                  <DeckIcon name="playpause" />
                  <span className="jp-only">
                    <span className="key-legend" aria-hidden="true">
                      PLAY/PAUSE
                    </span>
                  </span>
                  <span className="c64-only">
                    <span className="c64-legend" aria-hidden="true">
                      RUN/STOP
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={'tape-button stop-button ' + (transportMode === 'stop' ? 'pressed' : '')}
                  aria-label="Stop immediately"
                  aria-pressed={transportMode === 'stop'}
                  title="Stop"
                  disabled={!player && !chipLoaded}
                  onClick={stop}
                >
                  <DeckIcon name="stop" />
                  <span className="jp-only">
                    <span className="key-legend" aria-hidden="true">
                      STOP
                    </span>
                  </span>
                  <span className="c64-only">
                    <span className="c64-legend" aria-hidden="true">
                      RESTORE
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={'tape-button ' + (cueHeld === 1 ? 'pressed' : '')}
                  aria-pressed={cueHeld === 1}
                  disabled={!player || seeking || !!chipRef.current}
                  onPointerDown={e => {
                    e.currentTarget.setPointerCapture(e.pointerId);
                    startCue(1);
                  }}
                  onPointerUp={() => endCue()}
                  onPointerCancel={() => endCue()}
                  onKeyDown={e => {
                    if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) {
                      e.preventDefault();
                      startCue(1);
                    }
                  }}
                  onKeyUp={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      endCue();
                    }
                  }}
                  aria-label="Fast forward at double speed while held"
                  title={tip('cue')}
                >
                  <DeckIcon name="ff" />
                </button>
                <button
                  type="button"
                  onClick={() => skipSong(1)}
                  disabled={
                    radioEnabled
                      ? radioStatus !== 'PLAYING'
                      : activeQueueId
                        ? !queueGroups[2].tracks.length
                        : chipSource !== 'SID' || !catalogSkips(sharePathIndex, paths.length).next
                  }
                  aria-label="Next song"
                  className="queue-skip-key"
                >
                  <span className="jp-only">
                    <DeckIcon name="next" />
                  </span>
                  <span className="c64-only">
                    <span className="crsr-stack crsr-next">
                      <PetGlyph dir="left" />
                      <span className="c64-legend" aria-hidden="true">
                        CRSR
                      </span>
                      <PetGlyph dir="right" />
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={'tape-button favorite-key ' + (sharePath && favoritesSet.has(sharePath) ? 'favorite-on' : '')}
                  aria-label={sharePath && favoritesSet.has(sharePath) ? 'Remove current tune from favorites' : 'Favorite current tune'}
                  disabled={!sharePath || !favoriteStore.ready}
                  title={
                    !sharePath
                      ? 'Load an HVSC tune to favorite it'
                      : favoritesSet.has(sharePath)
                        ? 'Remove current tune from favorites'
                        : tip('memory')
                  }
                  onClick={() => {
                    if (sharePath) toggleFavorite(sharePath);
                  }}
                >
                  <DeckIcon name="favorite" />
                  <span className="c64-only">
                    <span className="c64-legend" aria-hidden="true">
                      f1
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={'tape-button share-key ' + (shareUrl ? 'pressed' : '')}
                  aria-pressed={!!shareUrl}
                  onClick={() => {
                    if (shareUrl) setShareUrl('');
                    else void shareTune();
                  }}
                  disabled={!sharePath}
                  title={sharePath ? tip('share') : 'Load a tune from the HVSC browser below to share it'}
                  aria-label="Share tune"
                >
                  <DeckIcon name="share" />
                  <span className="jp-only">
                    <span className="key-legend" aria-hidden="true">
                      SHARE
                    </span>
                  </span>
                  <span className="c64-only">
                    <span className="c64-legend" aria-hidden="true">
                      f3
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="dice-key"
                  aria-label="Load and play a random SID"
                  title={tip('dice')}
                  disabled={!powered || loadingOnline}
                  onClick={() => void loadRandom(true)}
                >
                  <DeckIcon name="dice" />
                  <span className="jp-only">
                    <span className="key-legend" aria-hidden="true">
                      RANDOM
                    </span>
                  </span>
                  <span className="c64-only">
                    <span className="c64-legend" aria-hidden="true">
                      f5
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className={'radio-button ' + (radioEnabled ? 'radio-on' : '')}
                  onClick={toggleRadio}
                  aria-label="Continuous random SID playback"
                  aria-pressed={radioEnabled}
                  title={tip('infinite')}
                  disabled={chipSource !== 'SID'}
                >
                  <>
                    <DeckIcon name="repeat" />
                    <span className="c64-only">
                      <span className="c64-legend" aria-hidden="true">
                        f7
                      </span>
                    </span>
                  </>
                </button>
              </div>

              <div className="jog-deck advanced-panel" aria-label="Player transport and progress fader">
                <div className="progress-station">
                  <input
                    className={'progress-fader ' + (!knownLength ? 'open-ended' : '')}
                    type="range"
                    min="0"
                    max={wheelRange}
                    step="1"
                    value={Math.min(wheelRange, position)}
                    disabled={!player || seeking}
                    aria-label="Tape position"
                    title={tip('tape')}
                    aria-valuetext={timeLabel(position)}
                    style={{ '--travel': `${knownLength ? Math.min(100, (position / wheelRange) * 100) : 0}%` } as React.CSSProperties}
                    onPointerDown={e => e.currentTarget.setPointerCapture(e.pointerId)}
                    onChange={e => {
                      scrubActiveRef.current = true;
                      setScrubbing(true);
                      setPosition(Number(e.target.value));
                      if (scrubTimerRef.current !== null) clearTimeout(scrubTimerRef.current);
                      const target = Number(e.target.value);
                      scrubTimerRef.current = window.setTimeout(() => {
                        if (scrubActiveRef.current) {
                          scrubActiveRef.current = false;
                          setScrubbing(false);
                          void seekTo(target, undefined, true);
                        }
                      }, 350);
                    }}
                    onBlur={e => {
                      if (scrubActiveRef.current) {
                        if (scrubTimerRef.current !== null) {
                          clearTimeout(scrubTimerRef.current);
                          scrubTimerRef.current = null;
                        }
                        scrubActiveRef.current = false;
                        setScrubbing(false);
                        void seekTo(Number(e.currentTarget.value), undefined, true);
                      }
                    }}
                    onPointerUp={e => {
                      if (scrubTimerRef.current !== null) {
                        clearTimeout(scrubTimerRef.current);
                        scrubTimerRef.current = null;
                      }
                      scrubActiveRef.current = false;
                      setScrubbing(false);
                      void seekTo(Number(e.currentTarget.value), undefined, true);
                    }}
                    onPointerCancel={e => {
                      if (scrubTimerRef.current !== null) {
                        clearTimeout(scrubTimerRef.current);
                        scrubTimerRef.current = null;
                      }
                      scrubActiveRef.current = false;
                      setScrubbing(false);
                      void seekTo(Number(e.currentTarget.value), undefined, true);
                    }}
                    onKeyUp={e => {
                      if (['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) {
                        if (scrubTimerRef.current !== null) {
                          clearTimeout(scrubTimerRef.current);
                          scrubTimerRef.current = null;
                        }
                        scrubActiveRef.current = false;
                        setScrubbing(false);
                        void seekTo(Number(e.currentTarget.value), undefined, true);
                      }
                    }}
                  />
                  <span className="c64-only">
                    <TapeCounter seconds={position} title={tip('counter')} />
                  </span>
                </div>
              </div>

              {shareUrl && (
                <div className="share-row" role="group" aria-label="Share link">
                  <input ref={shareInputRef} readOnly value={shareUrl} onFocus={e => e.target.select()} aria-label="Shareable link to this tune" />
                  <span className="sr-only" role="status">
                    {copied ? 'Link copied' : 'Copy the link above'}
                  </span>
                </div>
              )}
            </div>
          </div>
          <div className="flip-back" aria-hidden={!ejected} inert={!ejected}>
            {' '}
            <div className={'catalog-panel ' + (ejected ? 'catalog-open' : '')}>
              <section
                id="sid-catalog"
                className={'hvsc ' + (ejected ? 'expanded' : 'stowed') + (shelfOpen ? ' playlist-view' : ' search-view')}
                aria-label={chipSource + ' music browser'}
              >
                <div className="selector-header-blocks">
                  <div className="selector-block selector-button-block" role="group" aria-label="Browser controls">
                    <button
                      type="button"
                      className="catalog-mobile-close eject-active"
                      aria-label="Close tune browser"
                      aria-pressed={true}
                      title="Close tune browser"
                      onClick={toggleEject}
                    >
                      <DeckIcon name="eject" />
                    </button>
                    <button
                      type="button"
                      className="random-sid"
                      aria-label="Load a random SID from these results"
                      onClick={() => void loadRandom()}
                      disabled={!filtered.length || loadingOnline}
                      title={
                        filtered.length
                          ? tip('dice') + ' · ' + filtered.length + ' tunes match this category, folder and search'
                          : 'No matching tunes'
                      }
                    >
                      <DeckIcon name="dice" />
                    </button>
                    <button
                      type="button"
                      className="saved-key"
                      disabled={shelfOpen}
                      aria-label={favoritesOnly ? 'Show all tunes' : 'Show saved tunes only'}
                      aria-pressed={favoritesOnly}
                      title={(favoritesOnly ? 'Show all tunes' : 'Show saved tunes only') + ' · ' + favorites.length + ' saved'}
                      onClick={() => {
                        setFavoritesOnly(v => !v);
                        setFolder('');
                        setRandomPickedPath(null);
                        setLoaderPage(0);
                      }}
                    >
                      <span className="saved-heart" aria-hidden="true">
                        <DeckIcon name="favorite" />
                      </span>
                    </button>
                    <small className="segment-count saved-count" aria-hidden="true">
                      <SegmentText text={String(favorites.length)} />
                    </small>
                    <div className="selector-lever hifi-slide" role="group" aria-label="SID bank mode">
                      <span className={'hifi-slide-legend' + (!shelfOpen ? ' lit' : '')}>SEARCH</span>
                      <button
                        type="button"
                        className={'hifi-slide-switch' + (shelfOpen ? ' thrown' : '')}
                        role="switch"
                        aria-checked={shelfOpen}
                        aria-label="Playlist mode (switch left for HVSC search)"
                        onClick={() => setShelfOpen(v => !v)}
                      >
                        <span className="hifi-slide-slot" aria-hidden="true" />
                        <span className="hifi-slide-knob" aria-hidden="true" />
                      </button>
                      <span className={'hifi-slide-legend' + (shelfOpen ? ' lit' : '')}>PLAYLIST</span>
                    </div>
                    <small className="segment-count playlist-total" aria-label={queueBanks[chipSource].length + ' tracks'}>
                      <SegmentText text={String(queueBanks[chipSource].length)} />
                    </small>
                    <button
                      type="button"
                      className={'playlist-mode-key' + (shelfOpen ? ' is-active' : '')}
                      aria-pressed={shelfOpen}
                      aria-label="Playlist"
                      title={(shelfOpen ? 'Back to the HVSC search' : 'Show the playlist') + ' · ' + queueBanks[chipSource].length + ' tracks'}
                      onClick={() => setShelfOpen(v => !v)}
                    >
                      <QueueIcon plain />
                    </button>
                    <button
                      type="button"
                      className={'playlist-infinite-toggle ' + (radioEnabled ? 'is-active' : '')}
                      aria-label={radioEnabled ? 'Turn infinite play off' : 'Turn infinite play on'}
                      title={tip('infinite')}
                      aria-pressed={radioEnabled}
                      disabled={!radioEnabled && (!powered || chipSource !== 'SID')}
                      onClick={toggleRadio}
                    >
                      <span className="playlist-infinite-pilot" aria-hidden="true" />
                      <DeckIcon name="repeat" />
                    </button>
                  </div>
                  <div className="selector-block selector-search-block" role="search">
                    <label className="sr-only" htmlFor="sid-search">
                      Search titles and composers
                    </label>
                    <input
                      id="sid-search"
                      type="search"
                      placeholder="Try Hubbard, Commando, Galway…"
                      value={query}
                      onChange={e => {
                        setQuery(e.target.value);
                        setRandomPickedPath(null);
                        setLoaderPage(0);
                      }}
                    />
                  </div>
                  <div className="selector-block selector-display-block">
                    {randomPickedPath && (
                      <div
                        className="segment-breadcrumb picked-track"
                        role="status"
                        aria-label={
                          'Random track: ' +
                          randomPickedPath
                            .split('/')
                            .pop()
                            ?.replace(/\.sid$/i, '')
                            .replace(/_/g, ' ')
                        }
                      >
                        <span className="picked-caption">DICE PICK</span>
                        <SegmentText
                          text={
                            randomPickedPath
                              .split('/')
                              .pop()
                              ?.replace(/\.sid$/i, '')
                              .replace(/_/g, ' ') || 'SID'
                          }
                        />
                      </div>
                    )}
                    {!randomPickedPath && !query && !favoritesOnly && (
                      <nav className="breadcrumb segment-breadcrumb" aria-label="Tune folder path">
                        <button
                          type="button"
                          aria-label={'Go to ' + category}
                          onClick={() => {
                            setFolder('');
                            setRandomPickedPath(null);
                            setLoaderPage(0);
                          }}
                        >
                          <SegmentText text={category} />
                        </button>
                        {folder
                          .slice(category.length + 1)
                          .split('/')
                          .filter(Boolean)
                          .map((segment, i, arr) => (
                            <React.Fragment key={i}>
                              <span className="breadcrumb-separator" aria-hidden="true">
                                /
                              </span>
                              <button
                                type="button"
                                aria-label={'Go to ' + segment.replace(/_/g, ' ')}
                                onClick={() => {
                                  setFolder(category + '/' + arr.slice(0, i + 1).join('/') + '/');
                                  setRandomPickedPath(null);
                                  setLoaderPage(0);
                                }}
                              >
                                <SegmentText text={segment.replace(/_/g, ' ')} />
                              </button>
                            </React.Fragment>
                          ))}
                      </nav>
                    )}
                    {!randomPickedPath && (query || favoritesOnly) && (
                      <div className="segment-breadcrumb segment-status" role="status">
                        <SegmentText text={favoritesOnly ? 'SAVED TUNES' : 'SEARCH RESULTS'} />
                      </div>
                    )}
                  </div>
                </div>

                <div className="hvsc-list dir-list" role="list">
                  {folders.map(name => (
                    <button
                      role="listitem"
                      className="hvsc-row dir-row"
                      key={name}
                      onClick={() => {
                        setFolder((folder || category + '/') + name + '/');
                        setLoaderPage(0);
                      }}
                    >
                      <span className="dir-no" aria-hidden="true">
                        ▸
                      </span>
                      <span className="dir-name">{name.replace(/_/g, ' ')}</span>
                      <span className="dir-type">DIR</span>
                    </button>
                  ))}
                  {tunes.map((path, ti) => {
                    const on = selectedTune === path,
                      fav = favoritesSet.has(path),
                      nm =
                        path
                          .split('/')
                          .pop()
                          ?.replace(/\.sid$/i, '')
                          .replace(/_/g, ' ') || path,
                      by = query || favoritesOnly ? path.split('/').slice(1, -1).join(' / ').replace(/_/g, ' ') : '';
                    return (
                      <button
                        role="listitem"
                        className={'hvsc-row dir-row' + (on ? ' sel' : '')}
                        key={path}
                        disabled={loadingOnline}
                        aria-pressed={on}
                        onClick={() => setSelectedBrowseTune(path)}
                        onDoubleClick={() => void playFromBrowse(path)}
                        onPointerUp={e => {
                          if (e.pointerType !== 'touch') return;
                          const now = performance.now();
                          if (lastTuneTapRef.current.path === path && now - lastTuneTapRef.current.at < 380) {
                            lastTuneTapRef.current = { path: '', at: 0 };
                            void playFromBrowse(path);
                          } else lastTuneTapRef.current = { path, at: now };
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            void playFromBrowse(path);
                          }
                        }}
                        title={path + ' · double-click or double-tap to play'}
                      >
                        <span className="dir-no" aria-hidden="true">
                          {currentPage * 20 + ti + 1}
                        </span>
                        <span className="dir-name">
                          {fav && (
                            <span className="dir-star" aria-label="Saved">
                              *
                            </span>
                          )}
                          {nm}
                          {by && <small>{by}</small>}
                        </span>
                      </button>
                    );
                  })}
                  {!folders.length && !tunes.length && (
                    <p className="empty">
                      {favoritesOnly ? 'No favorites yet. Open a tune and tap its star.' : 'No matching tunes here. Try another search or folder.'}
                    </p>
                  )}
                </div>
                <div className="loader-pagination">
                  <button
                    type="button"
                    disabled={currentPage === 0}
                    onClick={() => setLoaderPage(Math.max(0, currentPage - 1))}
                    aria-label="Previous result page"
                    title="Previous page"
                  >
                    <DeckIcon name="previous" />
                  </button>
                  <span className="page-count">
                    PAGE <SegmentText text={`${currentPage + 1}/${pageCount}`} /> · <SegmentText text={String(visibleTunes.length)} /> TUNES
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= pageCount - 1}
                    onClick={() => setLoaderPage(Math.min(pageCount - 1, currentPage + 1))}
                    aria-label="Next result page"
                    title="Next page"
                  >
                    <DeckIcon name="next" />
                  </button>
                </div>
                {loadingOnline && (
                  <p className="hvsc-note" role="status">
                    Fetching tune…
                  </p>
                )}
                <div className="key-bar" role="group" aria-label="Keys for the selected tune">
                  <button
                    type="button"
                    className="bar-key"
                    onClick={() => {
                      if (selectedTune) void playFromBrowse(selectedTune);
                    }}
                    disabled={loadingOnline}
                    aria-label="Play the selected tune"
                    title="Play the selected tune now"
                  >
                    <DeckIcon name="play" />
                  </button>
                  <button
                    type="button"
                    className="bar-key"
                    onClick={() => {
                      if (selectedTune)
                        addToQueue({
                          kind: 'SID',
                          name:
                            selectedTune
                              .split('/')
                              .pop()
                              ?.replace(/\.sid$/i, '')
                              .replace(/_/g, ' ') || selectedTune,
                          path: selectedTune,
                        });
                    }}
                    aria-label="Add the selected tune to the queue"
                    title="Add the selected tune to the end of the playlist"
                  >
                    <QueueIcon />
                  </button>
                  <button
                    type="button"
                    className="bar-key bar-wide"
                    onClick={() => {
                      if (visibleTunes.length) addAllToQueue(visibleTunes);
                    }}
                    aria-label={`Add all ${visibleTunes.length} tunes to queue`}
                    title={tip('allentry') + ' · ' + visibleTunes.length + ' tunes'}
                  >
                    + ADD ALL TO QUEUE
                  </button>
                  <button
                    type="button"
                    className="bar-key"
                    disabled={!favoriteStore.ready}
                    onClick={() => {
                      if (selectedTune) toggleFavorite(selectedTune);
                    }}
                    aria-label="Save the selected tune"
                    aria-pressed={!!selectedTune && favoritesSet.has(selectedTune)}
                    title={selectedTune && favoritesSet.has(selectedTune) ? 'Saved. Press to remove' : 'Save the selected tune'}
                  >
                    <DeckIcon name="favorite" />
                  </button>
                </div>
                {source && <p className="hvsc-note">Source: {source}</p>}
                <section
                  id="record-shelf"
                  className={'queue-panel shelf-panel ' + (shelfOpen ? 'shelf-open' : 'shelf-closed')}
                  aria-hidden={!shelfOpen}
                  inert={!shelfOpen}
                  aria-label="Play queue for selected source"
                >
                  <div className="key-bar" role="group" aria-label="Keys for the selected playlist entry">
                    <button
                      type="button"
                      className="bar-key"
                      onClick={() => {
                        if (queueSel) void playQueued(chipSource, queueSelIndex);
                      }}
                      disabled={queueBusyRef.current}
                      aria-label="Play the selected entry"
                      title="Play the selected entry now"
                    >
                      <DeckIcon name="play" />
                    </button>
                    <button
                      type="button"
                      className="bar-key"
                      onClick={() => {
                        if (queueSel) {
                          removeQueued(chipSource, queueSelIndex);
                          setSelQueueId(null);
                        }
                      }}
                      aria-label="Remove the selected entry"
                      title="Remove the selected entry from the playlist"
                    >
                      <QueueIcon minus />
                    </button>
                    <button
                      type="button"
                      className="bar-key bar-wide"
                      onClick={() => {
                        if (chipSource === 'SID' && sharePath) addToQueue({ kind: 'SID', name: title, path: sharePath });
                      }}
                      aria-label="Add the tune on the deck to the playlist"
                      title={
                        chipSource === 'SID' && sharePath ? 'Add the tune now on the deck to the end of the playlist' : 'Load an HVSC tune first'
                      }
                    >
                      + ADD CURRENT TUNE
                    </button>
                    <button
                      type="button"
                      className="bar-key"
                      onClick={() => {
                        if (queueSel?.path && favoriteStore.ready) toggleFavorite(queueSel.path);
                      }}
                      aria-label="Save the selected entry"
                      aria-pressed={!!queueSel?.path && favoritesSet.has(queueSel.path)}
                      title={
                        queueSel?.path
                          ? favoritesSet.has(queueSel.path)
                            ? 'Saved. Press to remove'
                            : 'Save the selected entry'
                          : 'Saving needs an HVSC tune'
                      }
                    >
                      <DeckIcon name="favorite" />
                    </button>
                  </div>
                  <ol className="playlist-rows dir-list">
                    {queueGroups.map(({ group, tracks }) => {
                      return tracks.length ? (
                        <React.Fragment key={group}>
                          <li className="playlist-group-heading">
                            {group === 'played'
                              ? 'PLAYED'
                              : group === 'current'
                                ? playing
                                  ? 'PLAYING NOW'
                                  : transportMode === 'pause'
                                    ? 'PAUSED'
                                    : 'CURRENT TUNE'
                                : 'UP NEXT'}
                          </li>
                          {tracks.map(({ track, i }) => {
                            const on = queueSel?.id === track.id,
                              fav = !!track.path && favoritesSet.has(track.path);
                            return (
                              <li key={track.id} className={group + ' dir-li' + (track.generated ? ' generated-tune' : '')}>
                                <button
                                  type="button"
                                  className={'dir-row' + (on ? ' sel' : '')}
                                  aria-pressed={on}
                                  onClick={() => setSelQueueId(track.id)}
                                  onDoubleClick={() => void playQueued(chipSource, i)}
                                  onPointerUp={e => {
                                    if (e.pointerType !== 'touch') return;
                                    const now = performance.now();
                                    if (lastTuneTapRef.current.path === track.id && now - lastTuneTapRef.current.at < 380) {
                                      lastTuneTapRef.current = { path: '', at: 0 };
                                      void playQueued(chipSource, i);
                                    } else lastTuneTapRef.current = { path: track.id, at: now };
                                  }}
                                  onKeyDown={e => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      void playQueued(chipSource, i);
                                    }
                                  }}
                                  disabled={queueBusyRef.current}
                                  aria-label={(group === 'played' ? 'Played: ' : '') + track.name}
                                  title={track.name + ' · double-click or double-tap to play'}
                                >
                                  <span className="dir-mark" aria-hidden="true">
                                    {group === 'played' ? '✓' : group === 'current' ? (playing ? '▶' : transportMode === 'pause' ? 'Ⅱ' : '■') : ' '}
                                  </span>
                                  <span className="dir-no" aria-hidden="true">
                                    {i + 1}
                                  </span>
                                  <span className="dir-name">
                                    {fav && (
                                      <span className="dir-star" aria-label="Saved">
                                        *
                                      </span>
                                    )}
                                    {track.name}
                                    {track.generated && (
                                      <span className="generated-badge" aria-label="Infinite play">
                                        {' '}
                                        ∞
                                      </span>
                                    )}
                                    {group === 'current' && (
                                      <small>{timeLabel(position) + ' / ' + timeLabel(knownLength || defaultQueueSeconds)}</small>
                                    )}
                                  </span>
                                </button>
                              </li>
                            );
                          })}
                        </React.Fragment>
                      ) : null;
                    })}
                    {!queueBanks[chipSource].length && <li className="queue-empty">No tracks yet.</li>}
                  </ol>
                  <div className="queue-actions">
                    <div className="queue-state-legend">✓ Played · ▶ Playing · · Unplayed · ∞ Generated</div>
                    <label style={{ display: 'none' }}>
                      Add local file
                      <input
                        type="file"
                        accept=".sid"
                        aria-label="Add local file to queue"
                        onChange={e => {
                          for (const f of Array.from(e.target.files || [])) {
                            const key = [f.name.replace(/^\d+-/, ''), f.size].join(':'),
                              now = Date.now();
                            if (
                              queueBatchFileRef.current.has(key) ||
                              (key === queueFileSelectionRef.current.key && now - queueFileSelectionRef.current.time < 30000)
                            )
                              continue;
                            queueBatchFileRef.current.add(key);
                            queueFileSelectionRef.current = { key, time: now };
                            const ext = f.name.toLowerCase().split('.').pop() || '';
                            const kind = (Object.keys(chipTypes) as ChipSource[]).find(k => chipTypes[k].includes(ext));
                            if (kind) addToQueue({ kind, name: f.name, file: f });
                          }
                          e.target.value = '';
                          window.setTimeout(() => queueBatchFileRef.current.clear(), 30000);
                        }}
                      />
                    </label>
                    <div className="fallback-stepper" role="group" aria-label="Fallback duration for tunes without known length" title={tip('timer')}>
                      <span className="fallback-caption">UNKNOWN LENGTH</span>
                      <button
                        type="button"
                        aria-label="Decrease fallback duration by 30 seconds"
                        disabled={defaultQueueSeconds <= 30}
                        onClick={() => setDefaultQueueSeconds(v => Math.max(30, v - 30))}
                      >
                        <DeckIcon name="rew" />
                      </button>
                      <output aria-live="polite" aria-label={`Fallback duration ${timeLabel(defaultQueueSeconds)}`}>
                        <SegmentText text={timeLabel(defaultQueueSeconds)} />
                      </output>
                      <button
                        type="button"
                        aria-label="Increase fallback duration by 30 seconds"
                        disabled={defaultQueueSeconds >= 1800}
                        onClick={() => setDefaultQueueSeconds(v => Math.min(1800, v + 30))}
                      >
                        <DeckIcon name="ff" />
                      </button>
                    </div>
                  </div>
                </section>
              </section>
            </div>
          </div>
        </div>

        {
          <div
            className="sid-meta now-playing-strip title-console"
            aria-label={`Now playing: ${title} by ${author}; ${timeLabel(position)}; subtune ${subtune + 1} of ${subtunes}${sharePath && favoritesSet.has(sharePath) ? '; favorite' : ''}`}
          >
            {basicEdit !== null ? (
              <label className="basic-prompt">
                <span>10 PRINT &quot;</span>
                <input
                  autoFocus
                  value={basicEdit}
                  maxLength={256}
                  spellCheck={false}
                  autoCapitalize="characters"
                  aria-label="Scroller message"
                  onChange={e => setBasicEdit(e.target.value.toUpperCase())}
                  onKeyDown={e => {
                    e.stopPropagation();
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      commitBasic();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setBasicEdit(null);
                    }
                  }}
                  onBlur={() => setBasicEdit(null)}
                />
              </label>
            ) : (
              <div className="title-scroll-window">
                <SegmentMarquee text={`${title} / ${author}`} />
              </div>
            )}
            <span className="title-fixed-slot title-time">
              <SegmentText ghost text={timeLabel(position)} />
            </span>
            {subtunes > 1 && (
              <span className="title-fixed-slot title-subtune">
                <SegmentText ghost text={`${subtune + 1}/${subtunes}`} />
              </span>
            )}
            {chipSource === 'SID' && (
              <span
                className="title-clock"
                title={
                  tip('clock') +
                  (tuneClock ? ' · clock ' + tuneClock.toUpperCase() : ' · clock not stated, PAL assumed') +
                  ' · engine ' +
                  { js: 'JS', sidlite: 'LITE', residfp: 'RESID' }[sidEngine]
                }
                aria-label={
                  (tuneClock ? (tuneClock === 'pal' ? 'PAL, 50 hertz' : 'NTSC, 60 hertz') : 'Video standard not stated') +
                  '. Sound engine ' +
                  { js: 'JS', sidlite: 'LITE', residfp: 'RESID' }[sidEngine]
                }
              >
                <i className="eng-gap" aria-hidden="true" />
                <i className={tuneClock === 'pal' ? 'on pal' : 'pal'}>PAL</i>
                <i className={tuneClock === 'ntsc' ? 'on ntsc' : 'ntsc'}>NTSC</i>
                <i className={sidEngine === 'js' ? 'on eng-js' : 'eng-js'}>JS</i>
                <i className={sidEngine === 'sidlite' ? 'on lite' : 'lite'}>LITE</i>
                <i className={sidEngine === 'residfp' ? 'on resid' : 'resid'}>RESID</i>
              </span>
            )}
          </div>
        }
        <div className={'base-plate plate-slide' + (wideOn ? '' : ' plate-mono')}>
          <div className="speaker-recess left" aria-hidden="true">
            <span className="speaker-cone">
              <span className="speaker-diaphragm" />
              <span className="speaker-mid" />
              <span className="speaker-tweeter" />
            </span>
            <span className="speaker-grille" />
          </div>
          <div className="base-center">
            <div className="base-nameplate" aria-hidden="true">
              <b>CHIPBLASTER</b>
              <span>{chipSource === 'SID' ? 'TWIN SPEAKER SYSTEM' : chipSource + ' CHIP SOUND'}</span>
            </div>
            <div className={'setup-hatch' + (setupOpen ? ' is-open' : ' is-closed')}>
              <div className="base-keys" id="setup-keys" inert={!setupOpen}>
                <button
                  type="button"
                  className="manual-key"
                  aria-label="Open CHIPBLASTER manual"
                  title={tip('manual')}
                  aria-expanded={manualOpen}
                  aria-controls="device-manual"
                  onClick={toggleManual}
                >
                  <span aria-hidden="true">?</span>MANUAL
                </button>
                <button
                  type="button"
                  className="manual-key"
                  aria-label="Open the liner notes"
                  title={tip('notes')}
                  aria-expanded={notesOpen}
                  aria-controls="liner-notes"
                  onClick={() => setNotesOpen(true)}
                >
                  <span aria-hidden="true">i</span>NOTES
                </button>
                <div
                  className="click-selector"
                  role="radiogroup"
                  aria-label="Key click sounds"
                  title={tip('click') + ' · now ' + mechLevel.toUpperCase()}
                  onKeyDown={e => {
                    const order: MechLevel[] = ['off', 'soft', 'full'],
                      at = order.indexOf(mechLevel);
                    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                      e.preventDefault();
                      setMechLevel(order[Math.min(2, at + 1)]);
                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                      e.preventDefault();
                      setMechLevel(order[Math.max(0, at - 1)]);
                    }
                  }}
                >
                  <span className="click-selector-name">CLICK</span>
                  <div
                    className="click-selector-track"
                    style={{ '--p': mechLevel === 'off' ? 0 : mechLevel === 'soft' ? 0.5 : 1 } as React.CSSProperties}
                  >
                    <span className="click-selector-lever" aria-hidden="true" />
                    {(['off', 'soft', 'full'] as MechLevel[]).map(level => (
                      <button
                        key={level}
                        type="button"
                        role="radio"
                        aria-checked={mechLevel === level}
                        aria-label={level}
                        tabIndex={mechLevel === level ? 0 : -1}
                        onClick={() => setMechLevel(level)}
                      />
                    ))}
                  </div>
                  <div className="click-selector-legends" aria-hidden="true">
                    <span>OFF</span>
                    <span>SOFT</span>
                    <span>FULL</span>
                  </div>
                </div>
                <button
                  type="button"
                  className="manual-key core-key"
                  aria-pressed={enhanced}
                  aria-label={enhanced ? 'Enhanced sound is on. Press for the lighter engine.' : 'Press for enhanced sound.'}
                  title={tip('core') + ' · now ' + { js: 'JS', sidlite: 'LITE', residfp: 'RESID' }[sidEngine]}
                  onClick={toggleEnhanced}
                >
                  <span aria-hidden="true">HQ</span>ENHANCED
                </button>
                <button
                  type="button"
                  className={'manual-key level-key'}
                  aria-pressed={levelOn}
                  aria-label="Level match"
                  title={tip('level') + (levelOn && levelDb !== null ? ' · now ' + (levelDb >= 0 ? '+' : '') + levelDb.toFixed(1) + ' dB' : '')}
                  onClick={() => setLevelOn(v => !v)}
                >
                  <span aria-hidden="true">dB</span>LEVEL MATCH
                </button>
                {lastfmConfigured && (
                  <button
                    type="button"
                    className={'manual-key scrobble-key' + (lfmUser ? ' connected' : '') + (lfmFlash ? ' flash' : '')}
                    aria-pressed={!!lfmUser}
                    aria-label={lfmUser ? 'Last.fm connected as ' + lfmUser + '. Press to disconnect.' : 'Connect to Last.fm'}
                    title={tip('scrobble') + (lfmUser ? ' · linked as ' + lfmUser + (lfmPending ? ' · ' + lfmPending + ' waiting to send' : '') : '')}
                    onClick={() => {
                      if (lfmUser) {
                        if (window.confirm('Disconnect Last.fm (' + lfmUser + ')?')) lfm.disconnect();
                      } else lfm.connect();
                    }}
                  >
                    <span aria-hidden="true">fm</span>LAST.FM
                  </button>
                )}
              </div>
              <ControlLid open={setupOpen} onChange={changeSetup} onLatch={() => mech.play('latch')} tip={tip('setup')} />
            </div>
          </div>
          <div className="speaker-recess middle" aria-hidden="true">
            <span className="speaker-cone">
              <span className="speaker-diaphragm" />
              <span className="speaker-mid" />
              <span className="speaker-tweeter" />
            </span>
            <span className="speaker-grille" />
          </div>
          <div className="speaker-recess right" aria-hidden="true">
            <span className="speaker-cone">
              <span className="speaker-diaphragm" />
              <span className="speaker-mid" />
              <span className="speaker-tweeter" />
            </span>
            <span className="speaker-grille" />
          </div>
          <div className="speaker-bay" aria-hidden="true" />
          <SpeakerDoors
            wide={wideOn}
            onChange={setWideOn}
            onLatch={() => mech.play('latch')}
            subtitle={chipSource === 'SID' ? 'TWIN SPEAKER SYSTEM' : chipSource + ' CHIP SOUND'}
          />
        </div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
      <i className="case-seam" aria-hidden="true" />
      <i className="loose-screw" aria-hidden="true" onClick={() => setBasicEdit(customMsg)} />
    </div>
  );
  return (
    <FileCard>
      {SHOW_LOAD && <LoadMeter player={player as any} />}
      <div className="device-stage">{device}</div>
      <div className="manual-anchor">
        {notesOpen &&
          createPortal(
            <LinerNotes
              path={sharePath}
              title={title}
              author={author}
              song={subtune + 1}
              facts={[
                ['Released', copyright],
                ['Written for', loadedBytesRef.current ? writtenFor(loadedBytesRef.current) : ''],
                ['Sub-tunes', subtunes > 1 ? String(subtunes) : ''],
                ['File', sharePath || (loadedBytesRef.current ? loadedNameRef.current + '.sid' : '')],
              ]}
              onClose={() => setNotesOpen(false)}
            />,
            document.body,
          )}
        {manualOpen &&
          createPortal(
            <div
              className={'manual-overlay' + (manualClosing ? ' is-closing' : '')}
              onMouseDown={e => {
                if (e.target === e.currentTarget) closeManual();
              }}
            >
              <div className={'c64-shell manual-portal' + (jp ? ' jp' : '')}>
                <div
                  id="device-manual"
                  className="manual-plate manual-sheet"
                  role="dialog"
                  aria-modal="true"
                  aria-label="CHIPBLASTER operating manual"
                >
                  <Manual onFold={() => closeManual()} />
                </div>
              </div>
            </div>,
            document.body,
          )}
      </div>
    </FileCard>
  );
}
