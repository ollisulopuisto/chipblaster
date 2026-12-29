// The two moving panels of the base plate: the sliding doors in front of the speakers and the drop-down control lid.
// Both can be tapped, or moved by finger: the panel then follows the finger, and keeps the speed the finger gave it when let go.
import { splitLine } from './logic';
import React, { useEffect, useLayoutEffect, useRef } from 'react';

const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

type Motion = {
  /** Draws position p: 0 is off or shut, 1 is on or open. `still`: the panel has come to rest there, and does not merely touch the stop before it knocks back. */
  draw: (p: number, still: boolean) => void;
  /** Acceleration, in travels per second squared, on the way to `target`. */
  force: (p: number, v: number, target: number) => number;
  /** Share of the speed that is left after hitting the end stop. */
  bounce: (target: number) => number;
  /** The panel hit its end stop. */
  onStop: () => void;
};

/** A panel with mass between two end stops. */
class PanelDrive {
  p: number; v = 0; target: number;
  private raf = 0; private last = 0; private hit = false;
  constructor(at: number, private m: Motion) { this.p = this.target = at; m.draw(at, true); }
  jump(to: number) { this.halt(); this.p = this.target = to; this.v = 0; this.m.draw(to, true); }
  hold(p: number) { this.halt(); this.p = clamp(p, 0, 1); this.m.draw(this.p, false); }
  run(target: number, v = 0) {
    this.halt(); this.target = target; this.v = v; this.hit = false; this.last = performance.now();
    this.raf = requestAnimationFrame(this.step);
  }
  halt() { cancelAnimationFrame(this.raf); this.raf = 0; }
  private step = (now: number) => {
    let left = Math.min(0.05, Math.max(0, (now - this.last) / 1000)); this.last = now;
    let done = false;
    while (left > 0 && !done) {
      const dt = Math.min(0.002, left); left -= dt;
      this.v += this.m.force(this.p, this.v, this.target) * dt;
      this.p += this.v * dt;
      const out = this.p <= 0 ? 0 : this.p >= 1 ? 1 : null;
      if (out !== null) {
        this.p = out;
        if (out === this.target) {
          if (!this.hit) { this.hit = true; this.m.onStop(); }
          this.v *= -(calm() ? 0 : this.m.bounce(out));
          done = Math.abs(this.v) < 0.12;
        } else this.v = 0;
      }
    }
    if (done) { this.p = this.target; this.v = 0; this.raf = 0; } else this.raf = requestAnimationFrame(this.step);
    this.m.draw(this.p, done);
  };
}

type Grip = {
  /** Position for a finger that has moved `d` px from where it took hold at position `p0`; `at` is the element it took hold of. */
  follow: (d: number, p0: number, at: HTMLElement, start: number) => number;
  axis: 'x' | 'y';
  /** May a drag begin in this direction? If not, the page scrolls as usual. */
  accepts: (d: number, p: number) => boolean;
  /** Where the panel goes when let go. */
  settle: (p: number, v: number) => number;
};

function usePanel(root: React.RefObject<HTMLElement | null>, on: boolean, onChange: (on: boolean) => void, motion: Motion, grip: Grip) {
  const drive = useRef<PanelDrive | null>(null);
  const live = useRef({ onChange, motion, grip, on }); live.current = { onChange, motion, grip, on };
  useLayoutEffect(() => {
    const el = root.current!;
    const d = drive.current = new PanelDrive(live.current.on ? 1 : 0, {
      draw: (p, still) => live.current.motion.draw(p, still), force: (p, v, t) => live.current.motion.force(p, v, t),
      bounce: t => live.current.motion.bounce(t), onStop: () => live.current.motion.onStop()
    });
    let hold: { id: number; x: number; y: number; p0: number; at: HTMLElement; claimed: boolean; trail: [number, number][] } | null = null;
    let swallow = false;
    const along = (x: number, y: number) => live.current.grip.axis === 'x' ? [x - hold!.x, y - hold!.y] : [y - hold!.y, x - hold!.x];
    const claim = (x: number, y: number, slack: number) => {
      const [a, b] = along(x, y);
      if (Math.max(Math.abs(a), Math.abs(b)) < slack) return;
      if (Math.abs(a) > Math.abs(b) && live.current.grip.accepts(a, hold!.p0)) hold!.claimed = true; else hold = null;
    };
    const down = (e: PointerEvent) => {
      const at = (e.target as Element).closest<HTMLElement>('[data-grip]');
      if (!at || !e.isPrimary || e.button) return;
      swallow = false;
      hold = { id: e.pointerId, x: e.clientX, y: e.clientY, p0: d.p, at, claimed: false, trail: [[e.timeStamp, d.p]] }; // a quick flick may arrive as a single move
    };
    const move = (e: PointerEvent) => {
      if (!hold || e.pointerId !== hold.id) return;
      if (!hold.claimed) { claim(e.clientX, e.clientY, 5); if (!hold?.claimed) return; }
      if (!el.hasPointerCapture(e.pointerId)) { try { el.setPointerCapture(e.pointerId); } catch { /* the pointer is already gone */ } }
      const p = clamp(live.current.grip.follow(along(e.clientX, e.clientY)[0], hold.p0, hold.at, live.current.grip.axis === 'x' ? hold.x : hold.y), 0, 1);
      d.hold(p);
      const now = e.timeStamp; // when the finger moved, not when a busy page got round to it
      hold.trail.push([now, p]);
      while (hold.trail.length > 2 && now - hold.trail[0][0] > 90) hold.trail.shift();
    };
    const up = (e: PointerEvent) => {
      if (!hold || e.pointerId !== hold.id) return;
      const h = hold; hold = null;
      if (!h.claimed) return;
      swallow = true; window.setTimeout(() => { swallow = false; }, 60);
      const now = e.timeStamp, first = h.trail[0], last = h.trail[h.trail.length - 1];
      // A finger that stopped before letting go gives no speed.
      const v = first && last && last[0] > first[0] && now - last[0] < 100 ? clamp((last[1] - first[1]) / (last[0] - first[0]) * 1000, -12, 12) : 0;
      const to = live.current.grip.settle(d.p, v);
      d.run(to, v);
      if ((to === 1) !== live.current.on) live.current.onChange(to === 1);
    };
    // Safari starts to scroll unless the very first touchmove is refused, so the direction is judged here.
    const touch = (e: TouchEvent) => {
      if (!hold) return;
      const t = e.touches[0];
      if (!hold.claimed) claim(t.clientX, t.clientY, 1);
      if (hold?.claimed && e.cancelable) e.preventDefault();
    };
    const click = (e: MouseEvent) => { if (swallow) { swallow = false; e.stopPropagation(); e.preventDefault(); } };
    el.addEventListener('pointerdown', down); el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    el.addEventListener('touchmove', touch, { passive: false }); el.addEventListener('click', click, true);
    return () => {
      d.halt();
      el.removeEventListener('pointerdown', down); el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.removeEventListener('touchmove', touch); el.removeEventListener('click', click, true);
    };
  }, []);
  useEffect(() => {
    const d = drive.current!, to = on ? 1 : 0;
    if (d.target === to) return;
    if (root.current!.offsetWidth) d.run(to, d.v); else d.jump(to);
  }, [on]);
}

/** Doors in front of three fixed speakers. Off, they cover the outer pair; on, they meet and cover the middle one. Linked, as if by a cord. */
export function SpeakerDoors({ wide, onChange, onLatch, subtitle }: { wide: boolean; onChange: (on: boolean) => void; onLatch: () => void; subtitle: string }) {
  const root = useRef<HTMLDivElement>(null), left = useRef<HTMLDivElement>(null), right = useRef<HTMLDivElement>(null);
  usePanel(root, wide, onChange, {
    // The travel of a door is exactly its own width.
    draw: (p, still) => { const rest = still ? (p ? 'on' : 'off') : ''; if (root.current!.dataset.rest !== rest) root.current!.dataset.rest = rest; left.current!.style.transform = `translateX(${(p - 1) * 100}%)`; right.current!.style.transform = `translateX(${(1 - p) * 100}%)`; },
    // Heavy doors on smooth rails: the hand leans in over the first eighth of the way, then they gather speed, roll on by their own weight and knock back a little off the stop.
    force: (p, v, target) => (target ? 1 : -1) * 4.4 * (0.4 + 0.6 * Math.min(1, Math.abs(p - (1 - target)) / 0.12)) - 0.4 * v,
    bounce: () => 0.22,
    onStop: onLatch
  }, {
    axis: 'x', accepts: () => true,
    follow: (d, p0, at) => p0 + d * (at === left.current ? 1 : -1) / at.offsetWidth,
    settle: (p, v) => Math.abs(v) > 0.8 ? (v > 0 ? 1 : 0) : p > 0.5 ? 1 : 0
  });
  return <div className="speaker-track" aria-hidden="true" ref={root}>{[left, right].map((ref, i) =>
    <div key={i} ref={ref} data-grip className={'speaker-door ' + (i ? 'right' : 'left')} onClick={() => onChange(!wide)}>
      <div className="door-badge"><div className="door-print"><b>{splitLine('CHIPBLASTER')[i]}</b><span>{splitLine(subtitle)[i]}</span></div></div>
    </div>)}</div>;
}

/** The control lid: a thick flap hinged along its bottom edge. Let go, it falls open against a damper; shut, a catch holds it. */
export function ControlLid({ open, onChange, onLatch, tip }: { open: boolean; onChange: (on: boolean) => void; onLatch: () => void; tip: string }) {
  const root = useRef<HTMLDivElement>(null), flap = useRef<HTMLDivElement>(null);
  const turn = Math.PI / 2;
  // Which sides of the flap the eye can see. Worked out here because Safari draws backface-visibility and clip-path wrongly on this box.
  // Must match .lid-well in style.css: the eye is 2000 px away and `eye` px above the top of the well.
  // A side that shows takes its visibility from the case, so that it goes away with the panel when the tune browser is open.
  const sides = (p: number) => {
    const [inside, front, edge] = Array.from(flap.current!.children) as HTMLElement[];
    const eye = window.innerWidth <= 700 ? 80 : 350, h = root.current!.offsetHeight;
    const facing = 2000 * Math.cos(p * turn) - (eye + h) * Math.sin(p * turn);
    front.style.visibility = facing > 0 ? '' : 'hidden';
    inside.style.visibility = facing < -edge.offsetHeight ? '' : 'hidden';
    edge.style.visibility = p > 0.015 ? '' : 'hidden';
  };
  usePanel(root, open, onChange, {
    draw: p => { const f = flap.current!; f.style.transform = `rotateX(${-90 * p}deg)`; f.style.setProperty('--fall', Math.sin(p * turn).toFixed(3)); sides(p); },
    // Opening is gravity: hardly any pull while the flap stands upright, all of it near the end. Closing is a steady push by hand.
    force: (p, v, target) => target ? 46 * Math.sin(p * turn + 0.09) - 11 * v : -22 - 7 * v,
    bounce: target => target ? 0.2 : 0,
    onStop: onLatch
  }, {
    axis: 'y', accepts: (d, p) => p < 0.5 ? d > 0 : d < 0,
    // The point under the finger stays under it: its height above the hinge is reach * cos(angle).
    follow: (d, p0, _at, start) => {
      const box = root.current!.getBoundingClientRect();
      if (p0 < 0.5) { const reach = Math.max(24, box.bottom - start); return Math.acos(clamp(Math.cos(p0 * turn) - d / reach, 0, 1)) / turn; }
      return Math.acos(clamp(Math.cos(p0 * turn) - d / box.height, 0, 1)) / turn;
    },
    settle: (p, v) => v < -0.6 || p < 0.08 ? 0 : 1
  });
  return <div className="lid-well" ref={root}><div className="lid-flap" ref={flap}>
    <div className="lid-inside" aria-hidden="true" />
    <button type="button" data-grip className="setup-lid" aria-label="Open control hatch" aria-expanded={open} aria-controls="setup-keys" title={tip} inert={open} onClick={() => onChange(true)}><span>CONTROL</span><i className="lid-shade" /></button>
    <button type="button" data-grip className="setup-tab" aria-label="Close control hatch" aria-expanded={open} aria-controls="setup-keys" title={tip} inert={!open} onClick={() => onChange(false)}><span>CONTROL</span></button>
  </div></div>;
}

/** A lever with a few fixed places, named on the panel under it. */
export function SlideSelector<T extends string>({ name, label, tip, value, places, onChange }: {
  name: string; label: string; tip: string; value: T; places: readonly { value: T; print: string; label: string }[]; onChange: (value: T) => void;
}) {
  const at = places.findIndex(place => place.value === value);
  const move = (e: React.KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const to = clamp(at + step, 0, places.length - 1);
    onChange(places[to].value);
    e.currentTarget.querySelectorAll<HTMLElement>('[role=radio]')[to].focus();
  };
  return <div className="click-selector" role="radiogroup" aria-label={label} title={tip} onKeyDown={move}>
    <span className="click-selector-name">{name}</span>
    <div className="click-selector-track" style={{ '--p': at / (places.length - 1) } as React.CSSProperties}>
      <span className="click-selector-lever" aria-hidden="true" />
      {places.map(place => <button key={place.value} type="button" role="radio" aria-checked={place.value === value} aria-label={place.label}
        tabIndex={place.value === value ? 0 : -1} onClick={() => onChange(place.value)} />)}
    </div>
    <div className="click-selector-legends" aria-hidden="true">{places.map(place => <span key={place.value}>{place.print}</span>)}</div>
  </div>;
}
