import type { Slot } from '@/data/types';

import { RIYADH } from './dates';

export type DayPart = 'night' | 'morning' | 'afternoon' | 'evening';
const ORDER: DayPart[] = ['night', 'morning', 'afternoon', 'evening'];

const hourFormat = new Intl.DateTimeFormat('en-US', { timeZone: RIYADH, hour: '2-digit', hourCycle: 'h23' });
const riyadhHour = (iso: string) => Number(hourFormat.format(new Date(iso))) % 24;

const partOf = (h: number): DayPart => (h < 4 ? 'night' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening');

export function groupSlots(slots: Slot[]): { part: DayPart; slots: Slot[] }[] {
  const by: Record<DayPart, Slot[]> = { night: [], morning: [], afternoon: [], evening: [] };
  for (const s of slots) by[partOf(riyadhHour(s.start))].push(s);
  return ORDER.filter((part) => by[part].length > 0).map((part) => ({ part, slots: by[part] }));
}
