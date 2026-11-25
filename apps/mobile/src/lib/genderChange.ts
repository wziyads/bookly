import { t, type Lang } from '@/i18n';
import { countForm, type CountForm } from '@/i18n/count';

import { localDigits } from './digits';

// The sentence's four forms; 100, 101, 102, 200… (`other`) read as `many`, the nearest of them.
const KEY: Record<CountForm, string> = { one: 'One', two: 'Two', few: 'Few', many: 'Many', other: 'Many' };

/** "You have N upcoming bookings for yourself...", with the count agreeing in Arabic by the shared rule (i18n/count.ts). */
export function genderChangeHave(n: number, lang: Lang): string {
  return t(`profile.genderChangeHave${KEY[countForm(n)]}`, { n: localDigits(String(n), lang) });
}
