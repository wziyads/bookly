import { formatDualDate } from '@app/core';

import type { Lang } from '@/i18n';

import { toArabicDigits } from './digits';

export const RIYADH = 'Asia/Riyadh';

// en-US with explicit numeric parts: Latin digits and no direction marks on any engine.
// Built on first use, not at import, so an engine problem cannot crash the app at start.
let partsFormat: Intl.DateTimeFormat | undefined;

function riyadhParts(at: Date) {
  partsFormat ??= new Intl.DateTimeFormat('en-US', {
    timeZone: RIYADH, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const p: Record<string, string> = {};
  for (const x of partsFormat.formatToParts(at)) p[x.type] = x.value;
  return { year: p.year, month: p.month, day: p.day, hour: Number(p.hour) % 24, minute: p.minute };
}

export function riyadhDay(at: Date): string {
  const p = riyadhParts(at);
  return `${p.year}-${p.month}-${p.day}`;
}

/** Weekday in Riyadh, 0 = Sunday ... 6 = Saturday (never the device zone). */
export function riyadhWeekday(at: Date): number {
  const [y, m, d] = riyadhDay(at).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function addDays(isoDay: string, n: number): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The same day `n` calendar months later; a day the month does not have becomes its last day (31 Jan + 1 → 28/29 Feb). */
export function addMonths(isoDay: string, n: number): string {
  const [y, m, d] = isoDay.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** Today (Riyadh) and the following days, at most 14 chips. */
export function dayChips(now: Date, maxDaysAhead: number): string[] {
  const today = riyadhDay(now);
  const last = Math.max(0, Math.min(maxDaysAhead, 13));
  return Array.from({ length: last + 1 }, (_, i) => addDays(today, i));
}

export function formatTime(iso: string, lang: Lang): string {
  const { hour, minute } = riyadhParts(new Date(iso));
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const time = `${h12}:${minute}`;
  if (lang === 'ar') return `${toArabicDigits(time)} ${hour < 12 ? 'ص' : 'م'}`;
  return `${time} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** An instant's wall-clock "HH:MM" in Riyadh, as shifts and venue sessions store it. */
export function riyadhWallTime(iso: string): string {
  const { hour, minute } = riyadhParts(new Date(iso));
  return `${String(hour).padStart(2, '0')}:${minute}`;
}

/** A wall-clock "HH:MM" (as shifts store it) in the same style as formatTime. */
export function formatWallTime(hhmm: string, lang: Lang): string {
  const [hour, minute] = hhmm.split(':').map(Number);
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  const time = `${h12}:${String(minute).padStart(2, '0')}`;
  if (lang === 'ar') return `${toArabicDigits(time)} ${hour < 12 ? 'ص' : 'م'}`;
  return `${time} ${hour < 12 ? 'AM' : 'PM'}`;
}

export function dualDate(isoDay: string, lang: Lang, hijriFirst: boolean): string {
  return formatDualDate(isoDay, lang, hijriFirst);
}

export function relativeDayKey(isoDay: string, now: Date): 'today' | 'tomorrow' | null {
  const today = riyadhDay(now);
  if (isoDay === today) return 'today';
  return isoDay === addDays(today, 1) ? 'tomorrow' : null;
}
