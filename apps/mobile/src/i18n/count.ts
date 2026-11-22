import { localDigits } from '@/lib/digits';

import { currentLang, t } from './index';

/**
 * A counted noun. Arabic takes four forms: one (خدمة واحدة), two (خدمتان), 3–10 (٣ خدمات) and 11 and up (١١ خدمة);
 * the last two digits decide (١٠٣ خدمات). English uses one or many. The key holds `one`, `two`, `few` and `many`,
 * with the number as `{{n}}`. Written out rather than left to Intl.PluralRules, which not every phone engine has.
 */
export function countText(key: string, n: number): string {
  const r = n % 100;
  // Zero takes the plural (٠ زيارات), like 3–10.
  const form = n === 1 ? 'one' : n === 2 ? 'two' : n === 0 || (r >= 3 && r <= 10) ? 'few' : 'many';
  return t(`${key}.${form}`, { n: localDigits(String(n), currentLang()) });
}
