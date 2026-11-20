import { describe, expect, it } from 'vitest';
import { prayerTimesFor } from './prayer';

const buraydah = { lat: 26.326, lng: 43.975 };
const riyadhMinutes = (d: Date) => {
  const l = new Date(d.getTime() + 3 * 3600_000);
  return l.getUTCHours() * 60 + l.getUTCMinutes();
};

describe('prayerTimesFor', () => {
  it('orders the five prayers and uses a 90 minute isha outside Ramadan', () => {
    const t = prayerTimesFor(buraydah, '2026-11-21');
    const ms = [t.fajr, t.dhuhr, t.asr, t.maghrib, t.isha].map(d => d.getTime());
    expect([...ms].sort((a, b) => a - b)).toEqual(ms);
    expect(riyadhMinutes(t.dhuhr)).toBeGreaterThanOrEqual(11 * 60 + 40);
    expect(riyadhMinutes(t.dhuhr)).toBeLessThanOrEqual(12 * 60 + 5);
    expect(t.isha.getTime() - t.maghrib.getTime()).toBe(90 * 60_000);
  });
  it('uses a 120 minute isha in Ramadan', () => {
    const t = prayerTimesFor(buraydah, '2026-02-20');
    expect(t.isha.getTime() - t.maghrib.getTime()).toBe(120 * 60_000);
  });
});
