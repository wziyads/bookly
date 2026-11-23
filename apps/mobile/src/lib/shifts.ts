import { toLatinDigits } from './digits';

const WALL = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Exactly HH:MM, 24-hour. */
export const isWallTime = (s: string): boolean => WALL.test(s);

/** A typed time ("9:30", "٠٩:٣٠") as HH:MM, or null. */
export function parseTime(input: string): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(toLatinDigits(input).trim());
  if (!m) return null;
  const out = `${m[1].padStart(2, '0')}:${m[2]}`;
  return isWallTime(out) ? out : null;
}

export const wallMinutes = (hhmm: string): number => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Two shifts on the same weekday share time. A shift ending before it starts runs to 24:00 for this check (as in the database). */
export function shiftsOverlap(rows: { weekday: number; start: string; end: string }[]): boolean {
  const spans = rows.map((r) => {
    const s = wallMinutes(r.start);
    const e = wallMinutes(r.end);
    return { wd: r.weekday, s, f: e < s ? 1440 : e };
  });
  return spans.some((a, i) => spans.some((b, j) => j > i && a.wd === b.wd && a.s < b.f && b.s < a.f));
}
