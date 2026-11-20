import { CalculationMethod, Coordinates, PrayerTimes } from 'adhan';
import { hijriParts } from './hijri';

export interface Coords { lat: number; lng: number }
export interface DayPrayerTimes { fajr: Date; dhuhr: Date; asr: Date; maghrib: Date; isha: Date }

export function prayerTimesFor(coords: Coords, isoDay: string): DayPrayerTimes {
  const [y, m, d] = isoDay.split('-').map(Number);
  const params = CalculationMethod.UmmAlQura();
  if (hijriParts(isoDay).month === 9) params.ishaInterval = 120;
  const t = new PrayerTimes(new Coordinates(coords.lat, coords.lng), new Date(y, m - 1, d), params);
  return { fajr: t.fajr, dhuhr: t.dhuhr, asr: t.asr, maghrib: t.maghrib, isha: t.isha };
}
