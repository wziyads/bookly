import { View } from 'react-native';

import type { BusinessDetail } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { formatWallTime, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { weeklyHours } from '@/lib/hours';
import { useClock } from '@/state/clock';
import { radius, space, useTheme } from '@/theme/tokens';
import { Txt } from '@/theme/ui';

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};
const DAYS = [0, 1, 2, 3, 4, 5, 6];

/** Seven rows over the regular shifts, today marked, plus the prayer and Ramadan notes. */
export function HoursTable({ business }: { business: Pick<BusinessDetail, 'shifts' | 'closesForPrayer' | 'prayerMinutes'> }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const today = riyadhWeekday(useClock()());
  const week = weeklyHours(business.shifts.filter((s) => s.schedule === 'regular'));
  const hasRamadan = business.shifts.some((s) => s.schedule === 'ramadan');
  return (
    <View style={{ gap: space.sm }}>
      {DAYS.map((day) => {
        const ranges = week[day];
        const isToday = day === today;
        return (
          <View
            key={day}
            testID={`hours-row-${day}`}
            style={{
              flexDirection: 'row',
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              columnGap: space.md,
              paddingVertical: space.sm,
              paddingHorizontal: space.md,
              borderRadius: radius.sm,
              borderWidth: isToday ? 1 : 0,
              borderColor: colors.primary,
              backgroundColor: isToday ? colors.surface : 'transparent',
            }}>
            <View style={{ gap: 2 }}>
              <Txt variant={isToday ? 'heading' : 'body'}>{t(`business.weekday.${day}`)}</Txt>
              {isToday ? <Txt variant="small" color={colors.primary}>{t('business.today')}</Txt> : null}
            </View>
            <View style={{ flexShrink: 1, alignItems: 'flex-end', gap: 2 }}>
              {ranges.length === 0 ? (
                <Txt muted>{t('business.closed')}</Txt>
              ) : (
                ranges.map((r) => (
                  <View key={`${r.start}-${r.end}`} style={{ alignItems: 'flex-end' }}>
                    <Txt>{`${formatWallTime(r.start, lang)} – ${formatWallTime(r.end, lang)}`}</Txt>
                    {toMin(r.end) <= toMin(r.start) ? <Txt variant="small" muted>{t('business.pastMidnight')}</Txt> : null}
                  </View>
                ))
              )}
            </View>
          </View>
        );
      })}
      {business.closesForPrayer ? (
        <Txt muted>{t('business.prayer', { n: localDigits(String(business.prayerMinutes), lang) })}</Txt>
      ) : null}
      {hasRamadan ? <Txt muted>{t('business.ramadan')}</Txt> : null}
    </View>
  );
}
