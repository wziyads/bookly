import { prayerTimesFor } from '@app/core';

import { addDays } from './dates';

/** About two years of prayer times for a city an admin adds (Umm al-Qura, computed on the device). */
export const CITY_PRAYER_DAYS = 760;

// A type, not an interface, so it can be sent as JSON to the database without a cast (an interface has no index signature).
export type PrayerRow = { day: string; fajr: string; dhuhr: string; asr: string; maghrib: string; isha: string };

/** One row per Riyadh day from `fromDay`, as the database's admin_save_city expects. */
export function prayerRows(coords: { lat: number; lng: number }, fromDay: string, days: number): PrayerRow[] {
  return Array.from({ length: days }, (_, i) => {
    const day = addDays(fromDay, i);
    const t = prayerTimesFor(coords, day);
    return { day, fajr: t.fajr.toISOString(), dhuhr: t.dhuhr.toISOString(), asr: t.asr.toISOString(), maghrib: t.maghrib.toISOString(), isha: t.isha.toISOString() };
  });
}
