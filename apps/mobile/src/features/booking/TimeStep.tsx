import { ScrollView, View } from 'react-native';

import type { AppErrorCode } from '@/lib/errors';
import type { BusinessDetail, Gender, Service, Slot } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dayChips, dualDate, formatTime, relativeDayKey, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { groupSlots } from '@/lib/slots';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useSlots } from '@/state/queries';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Chip, EmptyState, ErrorState, Loading, Txt } from '@/theme/ui';

/** Step 3: a day chip, then a time from that day's free slots. */
export function TimeStep({ business, service, gender, staffId, day, slot, notice, onDay, onSlot, onContinue }: {
  business: BusinessDetail;
  service: Service;
  gender: Gender;
  staffId: string | 'any';
  day: string | null;
  slot: Slot | null;
  notice: AppErrorCode | null;
  onDay: (day: string) => void;
  onSlot: (slot: Slot) => void;
  onContinue: () => void;
}) {
  const { colors } = useTheme();
  const lang = currentLang();
  const now = useClock()();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const slots = useSlots(day ? { serviceId: service.id, day, gender, ...(staffId === 'any' ? null : { staffId }) } : null);

  const label = (d: string) => {
    const rel = relativeDayKey(d, now);
    if (rel) return t(`booking.${rel}`);
    const weekday = t(`business.weekday.${riyadhWeekday(new Date(`${d}T12:00:00Z`))}`);
    return t('booking.dayChip', { weekday, day: localDigits(String(Number(d.slice(8))), lang) });
  };

  return (
    <View style={{ gap: space.lg }}>
      {notice ? (
        <Card style={{ borderColor: colors.danger }}>
          <Txt color={colors.danger}>{t(`errors.${notice}`)}</Txt>
        </Card>
      ) : null}

      <ScrollView horizontal accessibilityLabel={t('booking.days')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {dayChips(now, business.maxDaysAhead).map((d) => (
          <Chip key={d} label={label(d)} selected={day === d} onPress={() => onDay(d)} />
        ))}
      </ScrollView>

      {day === null ? (
        <Txt muted>{t('booking.pickDay')}</Txt>
      ) : (
        <>
          <Txt variant="heading">{dualDate(day, lang, hijriFirst)}</Txt>
          {slots.isPending ? (
            <Loading />
          ) : slots.isError ? (
            <ErrorState code={slots.error.code} onRetry={() => void slots.refetch()} />
          ) : slots.data.length === 0 ? (
            <EmptyState title={t('booking.noSlotsTitle')} hint={t('booking.noSlotsHint')} />
          ) : (
            groupSlots(slots.data).map((g) => (
              <View key={g.part} style={{ gap: space.sm }}>
                <Txt variant="small" muted heading>{t(`booking.part.${g.part}`)}</Txt>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
                  {g.slots.map((s) => (
                    <Chip key={s.start} label={formatTime(s.start, lang)} selected={slot?.start === s.start} onPress={() => onSlot(s)} />
                  ))}
                </View>
              </View>
            ))
          )}
        </>
      )}

      <Button label={t('booking.continue')} onPress={onContinue} disabled={slot === null} />
    </View>
  );
}
