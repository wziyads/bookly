import type { PetRecord, PetRecordKind } from '@/data/types';
import { parseWhole } from '@/features/biz/editors/numbers';
import { t, type Lang } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { localDigits } from '@/lib/digits';
import { toAppError } from '@/lib/errors';
import { localName } from '@/lib/names';

export const kindText = (k: PetRecordKind): string => t(`records.kindOf.${k}`);

/** The clinic that added a record, in the language (its Arabic name when it has no English one). */
export const clinicText = (r: Pick<PetRecord, 'clinicNameAr' | 'clinicNameEn'>, lang: Lang): string =>
  localName(r.clinicNameAr ?? '', r.clinicNameEn ?? '', lang);

/** A refused record in its own words: the general messages speak of bookings and other limits. */
export function recordErrorText(e: unknown): string {
  const code = toAppError(e).code;
  if (code === 'too_late') return t('records.tooLate');
  if (code === 'too_long') return t('records.tooLong');
  if (code === 'not_found') return t('records.gone');
  return errorText(e);
}

/** A typed day: the day, month and Gregorian year fields as written (any digits). */
export interface DateParts { day: string; month: string; year: string }
export const NO_DATE: DateParts = { day: '', month: '', year: '' };

/** A day (YYYY-MM-DD) as the fields show it, in the language's digits. */
export const partsOf = (isoDay: string | null, lang: Lang): DateParts => {
  if (!isoDay) return NO_DATE;
  const [y, m, d] = isoDay.split('-').map(Number);
  return { day: localDigits(String(d), lang), month: localDigits(String(m), lang), year: localDigits(String(y), lang) };
};

/**
 * The day the fields name: null when all are empty, 'hijri' for a year that looks Hijri (1300–1599: the fields ask for
 * the Gregorian one), 'bad' when incomplete or not a real day.
 */
export function dayFrom(p: DateParts): string | null | 'bad' | 'hijri' {
  if (!p.day.trim() && !p.month.trim() && !p.year.trim()) return null;
  if (parseWhole(p.year, 1300, 1599) !== null) return 'hijri';
  const y = parseWhole(p.year, 1900, 9999);
  const m = parseWhole(p.month, 1, 12);
  const d = parseWhole(p.day, 1, 31);
  if (y === null || m === null || d === null) return 'bad';
  const iso = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return new Date(`${iso}T00:00:00Z`).toISOString().slice(0, 10) === iso ? iso : 'bad';
}
