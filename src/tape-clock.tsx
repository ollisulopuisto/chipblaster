// The time into the tune, kept outside the state of App: a second that passes redraws the displays that show it, not the whole case.
import { Fragment, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';

export class TapeClock {
  private seconds = 0;
  private listeners = new Set<(seconds: number) => void>();
  get = () => this.seconds;
  set = (seconds: number) => {
    if (seconds === this.seconds) return;
    this.seconds = seconds;
    for (const tell of [...this.listeners]) tell(seconds);
  };
  listen = (tell: (seconds: number) => void) => {
    this.listeners.add(tell);
    return () => void this.listeners.delete(tell);
  };
}

function useSeconds(clock: TapeClock) {
  const [seconds, setSeconds] = useState(clock.get);
  useLayoutEffect(() => {
    setSeconds(clock.get());
    return clock.listen(setSeconds);
  }, [clock]);
  return seconds;
}

/** Draws its content again each time the clock moves. */
export function AtTime({ clock, children }: { clock: TapeClock; children: (seconds: number) => ReactNode }) {
  return <Fragment>{children(useSeconds(clock))}</Fragment>;
}

/** Calls `run` after the displays have taken the new time. */
export function OnTime({ clock, run }: { clock: TapeClock; run: () => void }) {
  const seconds = useSeconds(clock);
  useEffect(run, [seconds]);
  return null;
}
