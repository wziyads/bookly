import type { Lang } from '@/i18n';

import { toArabicDigits } from './digits';

/** Between a number and its unit, so a line never breaks between them («٣٠» at a line's end, «ر.س» on the next). */
const NBSP = '\u00a0';

/** SAR, VAT-inclusive. Two decimals only when the amount is not whole. */
export function formatSar(amount: number, lang: Lang): string {
  const fixed = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  const [whole, frac] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'ar' ? '٬' : ',');
  if (lang === 'en') return `SAR${NBSP}${grouped}${frac ? `.${frac}` : ''}`;
  return `${toArabicDigits(grouped)}${frac ? `٫${toArabicDigits(frac)}` : ''}${NBSP}ر.س`;
}
