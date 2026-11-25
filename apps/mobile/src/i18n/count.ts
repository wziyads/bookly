import { localDigits } from '@/lib/digits';

import { currentLang, t } from './index';

export type CountForm = 'one' | 'two' | 'few' | 'many' | 'other';

/** The form a count takes in Arabic (see countText); English keys read one, or the plural for the rest. */
export function countForm(n: number): CountForm {
  const r = n % 100;
  // Zero takes the plural (٠ زيارات), like 3–10; 100, 101, 102, 200… take the singular without tanween (١٠٠ حجز).
  return n === 1 ? 'one' : n === 2 ? 'two' : n === 0 || (r >= 3 && r <= 10) ? 'few' : n >= 100 && r <= 2 ? 'other' : 'many';
}

/**
 * A counted noun. Arabic takes four forms: one (خدمة واحدة), two (خدمتان), 3–10 (٣ خدمات) and 11 and up (١١ خدمة);
 * the last two digits decide (١٠٣ خدمات; ١٠٠ حجز). English uses one or many. The key holds `one`, `two`, `few`, `many` and `other`,
 * with the number as `{{n}}`. Written out rather than left to Intl.PluralRules, which not every phone engine has.
 */
export function countText(key: string, n: number): string {
  return t(`${key}.${countForm(n)}`, { n: localDigits(String(n), currentLang()) });
}
