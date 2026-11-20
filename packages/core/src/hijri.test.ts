import { describe, expect, it } from 'vitest';
import { formatDualDate, hijriParts } from './hijri';

describe('hijriParts', () => {
  it('maps known Gregorian days to Umm al-Qura dates', () => {
    expect(hijriParts('2026-02-18')).toEqual({ year: 1447, month: 9, day: 1 });
    expect(hijriParts('2026-03-20')).toEqual({ year: 1447, month: 10, day: 1 });
    expect(hijriParts('2026-05-27')).toEqual({ year: 1447, month: 12, day: 10 });
    expect(hijriParts('2027-02-08')).toEqual({ year: 1448, month: 9, day: 1 });
  });
});

describe('formatDualDate', () => {
  it('puts Hijri first when asked', () => {
    const [a, b] = formatDualDate('2026-02-18', 'en', true).split(' · ');
    expect(a).toContain('1447');
    expect(b).toContain('2026');
  });
  it('puts Gregorian first otherwise', () => {
    const [a, b] = formatDualDate('2026-02-18', 'en', false).split(' · ');
    expect(a).toContain('2026');
    expect(a).not.toContain('1447');
    expect(b).toContain('1447');
  });
  it('uses Arabic letters for ar', () => {
    expect(formatDualDate('2026-02-18', 'ar', true)).toMatch(/[؀-ۿ]/);
  });
});
