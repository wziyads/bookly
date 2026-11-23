import { addDays } from '@/lib/dates';

/** Midnight at the start of a Riyadh day, as an instant. */
export const riyadhMidnight = (day: string): string => new Date(`${day}T00:00:00+03:00`).toISOString();

/** `days` whole Riyadh days starting at `day`. */
export const daysRange = (day: string, days: number) => ({ from: riyadhMidnight(day), to: riyadhMidnight(addDays(day, days)) });
