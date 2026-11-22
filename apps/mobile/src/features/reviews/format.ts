import { currentLang } from '@/i18n';
import { localDigits } from '@/lib/digits';

/** 4.6 → "٤٫٦" in Arabic (Arabic decimal separator), "4.6" in English. */
export function ratingText(average: number): string {
  const s = average.toFixed(1);
  return currentLang() === 'ar' ? localDigits(s, 'ar').replace('.', '٫') : s;
}
/** One star (a symbol, the same in every language). */
export const STAR = '★';
/** "★★★★☆" for a rating out of five. */
export const stars = (n: number) => '★'.repeat(Math.max(0, Math.min(5, n))) + '☆'.repeat(Math.max(0, 5 - n));
