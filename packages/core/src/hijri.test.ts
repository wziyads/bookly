import { afterEach, describe, expect, it } from 'vitest';
import { _setFormatterFactoryForTests, formatDualDate, HIJRI_MONTHS_EN, hijriMonthEn, hijriParts, hijriSupported } from './hijri';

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

// One day in each Hijri month: Intl's English names carry the modifier letters ʻ ʼ ("Dhuʻl-Qiʻdah", "Rabiʻ I"), which
// the app's font draws with gaps around them.
const MONTH_DAYS = [
  ['2026-06-16', '1 Muharram 1448 AH', '١ محرم ١٤٤٨ هـ · ١٦ يونيو ٢٠٢٦'],
  ['2026-07-15', '1 Safar 1448 AH', '١ صفر ١٤٤٨ هـ · ١٥ يوليو ٢٠٢٦'],
  ['2026-08-14', '1 Rabi al-Awwal 1448 AH', '١ ربيع الأول ١٤٤٨ هـ · ١٤ أغسطس ٢٠٢٦'],
  ['2026-09-26', '15 Rabi al-Thani 1448 AH', '١٥ ربيع الآخر ١٤٤٨ هـ · ٢٦ سبتمبر ٢٠٢٦'],
  ['2026-10-12', '1 Jumada al-Ula 1448 AH', '١ جمادى الأولى ١٤٤٨ هـ · ١٢ أكتوبر ٢٠٢٦'],
  ['2026-11-25', '15 Jumada al-Akhirah 1448 AH', '١٥ جمادى الآخرة ١٤٤٨ هـ · ٢٥ نوفمبر ٢٠٢٦'],
  ['2026-01-04', '15 Rajab 1447 AH', '١٥ رجب ١٤٤٧ هـ · ٤ يناير ٢٠٢٦'],
  ['2026-01-20', '1 Shaban 1447 AH', '١ شعبان ١٤٤٧ هـ · ٢٠ يناير ٢٠٢٦'],
  ['2026-03-04', '15 Ramadan 1447 AH', '١٥ رمضان ١٤٤٧ هـ · ٤ مارس ٢٠٢٦'],
  ['2026-03-20', '1 Shawwal 1447 AH', '١ شوال ١٤٤٧ هـ · ٢٠ مارس ٢٠٢٦'],
  ['2026-05-02', '15 Dhu al-Qadah 1447 AH', '١٥ ذو القعدة ١٤٤٧ هـ · ٢ مايو ٢٠٢٦'],
  ['2026-05-18', '1 Dhu al-Hijjah 1447 AH', '١ ذو الحجة ١٤٤٧ هـ · ١٨ مايو ٢٠٢٦'],
] as const;

describe('Hijri month names', () => {
  it('in English are plain letters: no ʻ, ʼ or apostrophe, in either order', () => {
    for (const [day, hijri] of MONTH_DAYS) {
      expect(formatDualDate(day, 'en', true).split(' · ')[0]).toBe(hijri);
      expect(formatDualDate(day, 'en', false)).not.toMatch(/[ʻʼ'‘’]/);
    }
  });
  it('in English come from a fixed table, one per month', () => {
    expect(HIJRI_MONTHS_EN).toHaveLength(12);
    expect(HIJRI_MONTHS_EN.join()).not.toMatch(/[ʻʼ'‘’]/);
    expect(hijriMonthEn(11)).toBe('Dhu al-Qadah');
  });
  it('in Arabic are exactly as before', () => {
    for (const [day, , ar] of MONTH_DAYS) expect(formatDualDate(day, 'ar', true)).toBe(ar);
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
    expect(plainEn).toBe('22 November 2026 · 12 Jumada al-Akhirah 1448 AH');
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
    // Only Arabic uses the display formatter; English builds its Hijri text from the numbers.
    const s = formatDualDate('2026-02-18', 'ar', true);
    expect(s).not.toContain('·');
    expect(s).toContain('٢٠٢٦');
    expect(formatDualDate('2026-02-18', 'en', true)).toBe('1 Ramadan 1447 AH · 18 February 2026');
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
