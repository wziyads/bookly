export interface HijriParts { year: number; month: number; day: number }

type FormatterFactory = (locale: string, options: Intl.DateTimeFormatOptions) => Intl.DateTimeFormat;

const defaultFactory: FormatterFactory = (locale, options) => new Intl.DateTimeFormat(locale, options);
let factory: FormatterFactory = defaultFactory;
let supported: boolean | null = null;
let numeric: Intl.DateTimeFormat | null = null;

/** Test seam: replace how formatters are built (and forget the cached support check). Call with no argument to restore. */
export function _setFormatterFactoryForTests(f?: FormatterFactory): void {
  factory = f ?? defaultFactory;
  supported = null;
  numeric = null;
}

// Built when first needed, never at import: an engine without the calendar must not crash the app at start.
// Built once, on first use.
const numericFormatter = () => (numeric ??= factory('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric',
}));

function noonUtc(isoDay: string): Date {
  return new Date(`${isoDay}T12:00:00Z`);
}

function rawParts(isoDay: string): HijriParts {
  const parts = numericFormatter().formatToParts(noonUtc(isoDay));
  const get = (t: string) => Number(parts.find(p => p.type === t)!.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** True when this engine really formats Umm al-Qura dates (2026-11-22 is 12 Jumada al-Akhirah 1448). */
export function hijriSupported(): boolean {
  if (supported === null) {
    try {
      const p = rawParts('2026-11-22');
      supported = p.year === 1448 && p.month === 6 && p.day === 12;
    } catch {
      supported = false;
    }
  }
  return supported;
}

export function hijriParts(isoDay: string): HijriParts {
  if (!hijriSupported()) throw new Error('Hijri calendar is not supported on this engine');
  return rawParts(isoDay);
}

// Engines disagree on separators: the iPhone's puts a comma before the year ("١٢ جمادى الآخرة، ١٤٤٨ هـ"),
// Node's does not. Drop them so every device shows the same text.
const tidy = (s: string) => s.replace(/[،,]/g, '').replace(/\s+/g, ' ').trim();

/** Hijri and Gregorian together; the Gregorian date alone when the engine cannot do Hijri. */
export function formatDualDate(isoDay: string, locale: 'ar' | 'en', hijriFirst: boolean): string {
  const tag = locale === 'ar' ? 'ar-SA' : 'en-GB';
  const opts = { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' } as const;
  let greg: string;
  try {
    greg = tidy(factory(`${tag}-u-ca-gregory`, opts).format(noonUtc(isoDay)));
  } catch {
    return isoDay; // never throw from a display helper
  }
  if (!hijriSupported()) return greg;
  try {
    const hijri = tidy(factory(`${tag}-u-ca-islamic-umalqura`, opts).format(noonUtc(isoDay)));
    return hijriFirst ? `${hijri} · ${greg}` : `${greg} · ${hijri}`;
  } catch {
    return greg;
  }
}
