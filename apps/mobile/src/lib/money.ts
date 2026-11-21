import type { Lang } from '@/i18n';

import { toArabicDigits } from './digits';

/** SAR, VAT-inclusive. Two decimals only when the amount is not whole. */
export function formatSar(amount: number, lang: Lang): string {
  const fixed = Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
  const [whole, frac] = fixed.split('.');
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, lang === 'ar' ? '٬' : ',');
  if (lang === 'en') return `SAR ${grouped}${frac ? `.${frac}` : ''}`;
  return `${toArabicDigits(grouped)}${frac ? `٫${toArabicDigits(frac)}` : ''} ر.س`;
}
