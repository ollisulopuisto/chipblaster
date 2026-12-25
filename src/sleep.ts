// The sleep timer. It counts by the clock on the wall, so a page that the browser has slowed down in the background still stops on time.
import { useEffect, useRef, useState } from 'react';
import { sleepGain, sleepMinutes, type SleepSetting } from './logic';

/** `fade` gets the loudness, 1 to 0, during the last minute; `end` stops the music. Returns the whole minutes left, or null when the timer is off. */
export function useSleepTimer(setting: SleepSetting, fade: (gain: number) => void, end: () => void) {
  const [left, setLeft] = useState<number | null>(null);
  const live = useRef({ fade, end });
  live.current = { fade, end };
  useEffect(() => {
    if (setting === 'off') return;
    const until = Date.now() + Number(setting) * 60_000;
    const tick = () => {
      const ms = until - Date.now();
      setLeft(sleepMinutes(ms));
      live.current.fade(sleepGain(ms));
      if (ms <= 0) live.current.end();
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => {
      window.clearInterval(id);
      setLeft(null);
      live.current.fade(1);
    };
  }, [setting]);
  return left;
}
