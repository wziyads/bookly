import { CITY_PRAYER_DAYS, prayerRows } from './cityPrayer';

const BURAYDAH = { lat: 26.326, lng: 43.975 };

test('one row per day, as ISO strings, starting on the given Riyadh day', () => {
  const rows = prayerRows(BURAYDAH, '2026-11-22', 3);
  expect(rows.map((r) => r.day)).toEqual(['2026-11-22', '2026-11-23', '2026-11-24']);
  for (const r of rows) {
    for (const k of ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'] as const) expect(r[k]).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(Date.parse(r.fajr)).toBeLessThan(Date.parse(r.dhuhr));
  }
});

test('outside Ramadan, Isha is 90 minutes after Maghrib (Umm al-Qura)', () => {
  const [r] = prayerRows(BURAYDAH, '2026-11-22', 1);
  expect(Date.parse(r.isha) - Date.parse(r.maghrib)).toBe(90 * 60_000);
});

test('a new city gets about two years of prayer times', () => {
  expect(CITY_PRAYER_DAYS).toBeGreaterThanOrEqual(730);
});
