export interface HijriParts { year: number; month: number; day: number }

const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', {
  timeZone: 'UTC', year: 'numeric', month: 'numeric', day: 'numeric',
});

function noonUtc(isoDay: string): Date {
  return new Date(`${isoDay}T12:00:00Z`);
}

export function hijriParts(isoDay: string): HijriParts {
  const parts = hijriFmt.formatToParts(noonUtc(isoDay));
  const get = (t: string) => Number(parts.find(p => p.type === t)!.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function formatDualDate(isoDay: string, locale: 'ar' | 'en', hijriFirst: boolean): string {
  const tag = locale === 'ar' ? 'ar-SA' : 'en-GB';
  const opts = { timeZone: 'UTC', year: 'numeric', month: 'long', day: 'numeric' } as const;
  const hijri = new Intl.DateTimeFormat(`${tag}-u-ca-islamic-umalqura`, opts).format(noonUtc(isoDay));
  const greg = new Intl.DateTimeFormat(`${tag}-u-ca-gregory`, opts).format(noonUtc(isoDay));
  return hijriFirst ? `${hijri} · ${greg}` : `${greg} · ${hijri}`;
}
