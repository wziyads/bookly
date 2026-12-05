import { useEffect, useRef, useState } from 'react';

/**
 * While `day` is null and `enabled`, probes `days` in order with `probe` (resolves to the day's start count) and calls
 * `onFound(day)` for the first with at least one. `probing` is true until it finds one, runs out, fails, or `day` is set.
 */
export function useFirstFreeDay({ days, day, enabled, key, probe, onFound }: {
  days: string[];
  day: string | null;
  enabled: boolean;
  /** Identity of the inputs: a change cancels the probing in progress and starts again (if `day` is still null). */
  key: string;
  probe: (day: string) => Promise<number>;
  onFound: (day: string) => void;
}): { probing: boolean } {
  // The inputs whose probing has ended (found, ran out, or failed); `probing` is derived, so no state is set while an effect starts.
  const [settled, setSettled] = useState<string | null>(null);
  // The latest callbacks, so a new function identity never restarts the probing.
  const latest = useRef({ probe, onFound, day });
  useEffect(() => {
    latest.current = { probe, onFound, day };
  });
  const active = enabled && day === null;
  const daysKey = days.join(',');

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    const id = `${key}|${daysKey}`;
    void (async () => {
      try {
        for (const d of daysKey.split(',')) {
          const count = await latest.current.probe(d);
          if (cancelled) return;
          if (count > 0) {
            // A day the customer picked always wins, even before this effect's cleanup has run.
            if (latest.current.day === null) latest.current.onFound(d);
            break;
          }
        }
      } catch {
        // A failed probe stops here; the customer picks a day.
      }
      if (!cancelled) setSettled(id);
    })();
    return () => {
      cancelled = true;
    };
  }, [active, key, daysKey]);

  return { probing: active && settled !== `${key}|${daysKey}` };
}
