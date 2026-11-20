import { hijriParts } from './hijri';

export type PeriodKind = 'ramadan' | 'eid_fitr' | 'eid_adha';
export interface CalendarPeriod { kind: PeriodKind; startsOn: string; endsOn: string }

const DAY_MS = 86_400_000;

/** Gregorian days (ISO) belonging to a Hijri year, found by scanning. */
function daysOfHijriYear(hijriYear: number): { iso: string; month: number; day: number }[] {
  const approxGregorian = Math.floor((hijriYear - 1) * 354.367 / 365.2425 + 622);
  const out: { iso: string; month: number; day: number }[] = [];
  const end = Date.UTC(approxGregorian + 3, 0, 1);
  for (let t = Date.UTC(approxGregorian - 1, 0, 1); t < end; t += DAY_MS) {
    const iso = new Date(t).toISOString().slice(0, 10);
    const h = hijriParts(iso);
    if (h.year === hijriYear) out.push({ iso, month: h.month, day: h.day });
  }
  return out;
}

export function calendarPeriods(hijriYear: number): CalendarPeriod[] {
  const days = daysOfHijriYear(hijriYear);
  const range = (kind: PeriodKind, month: number, from: number, to: number): CalendarPeriod => {
    const sel = days.filter(d => d.month === month && d.day >= from && d.day <= to);
    return { kind, startsOn: sel[0].iso, endsOn: sel[sel.length - 1].iso };
  };
  return [
    range('ramadan', 9, 1, 30),
    range('eid_fitr', 10, 1, 3),
    range('eid_adha', 12, 10, 13),
  ];
}
