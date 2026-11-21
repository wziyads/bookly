import { afterEach, describe, expect, it } from 'vitest';
import { _setFormatterFactoryForTests, formatDualDate, hijriParts, hijriSupported } from './hijri';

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

describe('hijriSupported', () => {
  it('is true on this engine', () => {
    expect(hijriSupported()).toBe(true);
  });
});

describe('an engine that adds commas (the iPhone one)', () => {
  afterEach(() => _setFormatterFactoryForTests());
  it('shows the same text as every other engine', () => {
    const plainAr = formatDualDate('2026-11-22', 'ar', true);
    const plainEn = formatDualDate('2026-11-22', 'en', false);
    expect(plainAr).toBe('١٢ جمادى الآخرة ١٤٤٨ هـ · ٢٢ نوفمبر ٢٠٢٦');
    expect(plainEn).toBe('22 November 2026 · 12 Jumada II 1448 AH');
    _setFormatterFactoryForTests((locale, options) => {
      const real = new Intl.DateTimeFormat(locale, options);
      if (options.month !== 'long') return real;
      const comma = locale.startsWith('ar') ? '،' : ',';
      return { format: (d: Date) => real.format(d).replace(/ (?=[\d٠-٩]{4})/, `${comma} `) } as Intl.DateTimeFormat;
    });
    expect(formatDualDate('2026-11-22', 'ar', true)).toBe(plainAr);
    expect(formatDualDate('2026-11-22', 'en', false)).toBe(plainEn);
  });
});

describe('an engine without the Umm al-Qura calendar', () => {
  afterEach(() => _setFormatterFactoryForTests());
  const gregorianOnly = (locale: string, options: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat(locale.replace(/-u-ca-islamic-umalqura/, '-u-ca-gregory').replace('-ca-islamic-umalqura', '-ca-gregory'), options);

  it('is detected when the calendar is ignored', () => {
    _setFormatterFactoryForTests(gregorianOnly);
    expect(hijriSupported()).toBe(false);
  });
  it('is detected when building a formatter throws', () => {
    _setFormatterFactoryForTests(() => { throw new RangeError('bad calendar'); });
    expect(hijriSupported()).toBe(false);
  });
  it('shows the Gregorian date once, in both orders, and never throws', () => {
    _setFormatterFactoryForTests(gregorianOnly);
    for (const first of [true, false]) {
      const s = formatDualDate('2026-02-18', 'en', first);
      expect(s).not.toContain('·');
      expect(s).toContain('2026');
      expect(s).not.toContain('1447');
    }
  });
  it('still returns a date when every formatter throws on the Hijri locale', () => {
    _setFormatterFactoryForTests((locale, options) => {
      if (locale.includes('islamic')) throw new RangeError('no calendar');
      return new Intl.DateTimeFormat(locale, options);
    });
    expect(formatDualDate('2026-02-18', 'ar', true)).toMatch(/[؀-ۿ]/);
  });
  it('falls back to the Gregorian date when only the display formatter throws after the probe passed', () => {
    _setFormatterFactoryForTests((locale, options) => {
      if (locale.includes('islamic') && !locale.includes('nu-latn')) throw new RangeError('display failed');
      return new Intl.DateTimeFormat(locale, options);
    });
    expect(hijriSupported()).toBe(true);
    const s = formatDualDate('2026-02-18', 'en', true);
    expect(s).not.toContain('·');
    expect(s).toContain('2026');
  });
  it('hijriParts says why it cannot answer', () => {
    _setFormatterFactoryForTests(gregorianOnly);
    expect(() => hijriParts('2026-02-18')).toThrow(/not supported/);
  });
  it('the support check is cached', () => {
    let calls = 0;
    _setFormatterFactoryForTests((l, o) => { calls++; return new Intl.DateTimeFormat(l, o); });
    hijriSupported(); hijriSupported(); hijriParts('2026-02-18');
    expect(calls).toBe(1);
  });
});
