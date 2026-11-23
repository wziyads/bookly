import type { Slot } from '@/data/types';

import { RIYADH } from './dates';

export type DayPart = 'night' | 'morning' | 'afternoon' | 'evening';
const ORDER: DayPart[] = ['night', 'morning', 'afternoon', 'evening'];

// Built on first use, not at import, so an engine problem cannot crash the app at start.
let hourFormat: Intl.DateTimeFormat | undefined;
const riyadhHour = (iso: string) => {
  hourFormat ??= new Intl.DateTimeFormat('en-US', { timeZone: RIYADH, hour: '2-digit', hourCycle: 'h23' });
  return Number(hourFormat.format(new Date(iso))) % 24;
};

const partOf = (h: number): DayPart => (h < 4 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');

/** Slots (or anything with a start) by part of the day in Riyadh, in order. */
export function groupSlots<T extends Pick<Slot, 'start'>>(slots: T[]): { part: DayPart; slots: T[] }[] {
  const by: Record<DayPart, T[]> = { night: [], morning: [], afternoon: [], evening: [] };
  for (const s of slots) by[partOf(riyadhHour(s.start))].push(s);
  return ORDER.filter((part) => by[part].length > 0).map((part) => ({ part, slots: by[part] }));
}
