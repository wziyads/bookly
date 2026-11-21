import { t, type Lang } from '@/i18n';

import { localDigits } from './digits';

/** "ساعة", "ساعتين", "٣ ساعات", "١١ ساعة": the count and its noun agree in Arabic. */
export function hoursPhrase(n: number, lang: Lang): string {
  const key = n === 1 ? 'hoursOne' : n === 2 ? 'hoursTwo' : n >= 3 && n <= 10 ? 'hoursFew' : 'hoursMany';
  return t(`bookings.${key}`, { n: localDigits(String(n), lang) });
}
