import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { riyadhDay } from '@/lib/dates';

type Now = () => Date;
export const realClock: Now = () => new Date();
const ClockContext = createContext<Now>(realClock);

const DAY_MS = 86_400_000;
const RIYADH_OFFSET_MS = 3 * 3_600_000; // UTC+3, no daylight saving
/** Just past the next Riyadh midnight. */
const msToNextRiyadhDay = (at: number) => DAY_MS - ((at + RIYADH_OFFSET_MS) % DAY_MS) + 1000;

/**
 * Screens read "now" only through this, so tests can run on a fixed day. The real clock hands out a new `now` function
 * once per Riyadh day (at midnight, or when the app returns to the foreground on a new day), so open screens re-render.
 */
export function ClockProvider({ now, children }: { now: Now; children: ReactNode }) {
  const real = now === realClock;
  const [day, setDay] = useState(() => riyadhDay(new Date()));

  useEffect(() => {
    if (!real) return;
    const sync = () => setDay(riyadhDay(new Date()));
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      timer = setTimeout(() => { sync(); schedule(); }, msToNextRiyadhDay(Date.now()));
    };
    schedule();
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sync();
      // Timers pause in the background: set the next one from the present.
      clearTimeout(timer);
      schedule();
    });
    return () => { clearTimeout(timer); sub.remove(); };
  }, [real]);

  // A new function identity once per Riyadh day.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rolling = useMemo<Now>(() => () => new Date(), [day]);
  return <ClockContext.Provider value={real ? rolling : now}>{children}</ClockContext.Provider>;
}

export const useClock = (): Now => useContext(ClockContext);
