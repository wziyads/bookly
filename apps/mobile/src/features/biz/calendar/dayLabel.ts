import { currentLang, t } from '@/i18n';
import { relativeDayKey, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';

/** A short day name for a chip: today, tomorrow, or "weekday N". */
export function dayChipLabel(day: string, now: Date): string {
  const rel = relativeDayKey(day, now);
  if (rel) return t(`booking.${rel}`);
  const weekday = t(`business.weekday.${riyadhWeekday(new Date(`${day}T12:00:00Z`))}`);
  return t('booking.dayChip', { weekday, day: localDigits(String(Number(day.slice(8))), currentLang()) });
}
