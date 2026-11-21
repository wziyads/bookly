import { t, type Lang } from '@/i18n';

import { localDigits } from './digits';

/** "You have N upcoming bookings for yourself...", with the count agreeing in Arabic (1, 2, 3-10, 11+). */
export function genderChangeHave(n: number, lang: Lang): string {
  const key = n === 1 ? 'One' : n === 2 ? 'Two' : n >= 3 && n <= 10 ? 'Few' : 'Many';
  return t(`profile.genderChangeHave${key}`, { n: localDigits(String(n), lang) });
}
