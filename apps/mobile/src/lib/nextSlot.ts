import type { Lang } from '@/i18n';
import { t } from '@/i18n';

import { formatTime, relativeDayKey, riyadhDay, riyadhWeekday } from './dates';

/** "اليوم ٤:٠٠ م" / "غدًا ١٠:٠٠ ص" / "الخميس ٩:٠٠ ص" (Riyadh day and time). */
export function nextSlotLabel(iso: string, now: Date, lang: Lang): string {
  const at = new Date(iso);
  const rel = relativeDayKey(riyadhDay(at), now);
  const day = rel ? t(`booking.${rel}`, { lng: lang }) : t(`business.weekday.${riyadhWeekday(at)}`, { lng: lang });
  return `${day} ${formatTime(iso, lang)}`;
}
