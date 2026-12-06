import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { ScrollView, View } from 'react-native';

import type { AppErrorCode } from '@/lib/errors';
import type { BusinessDetail, Gender, Service, Slot } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dayChips, dualDate, formatTime, relativeDayKey, riyadhWeekday } from '@/lib/dates';
import { localDigits } from '@/lib/digits';
import { groupSlots } from '@/lib/slots';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useBackend } from '@/state/BackendProvider';
import { slotsQuery, useSlots } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Button, Chip, EmptyState, ErrorState, Loading, Txt } from '@/theme/ui';

import { Notice } from './parts';
import { useFirstFreeDay } from './useFirstFreeDay';

/** The bookable days (today first) as chips. */
export function DayChips({ maxDaysAhead, day, onDay }: { maxDaysAhead: number; day: string | null; onDay: (day: string) => void }) {
  const lang = currentLang();
  const now = useClock()();
  const label = (d: string) => {
    const rel = relativeDayKey(d, now);
    if (rel) return t(`booking.${rel}`);
    const weekday = t(`business.weekday.${riyadhWeekday(new Date(`${d}T12:00:00Z`))}`);
    return t('booking.dayChip', { weekday, day: localDigits(String(Number(d.slice(8))), lang) });
  };
  return (
    <ScrollView horizontal accessibilityLabel={t('booking.days')} showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
      {dayChips(now, maxDaysAhead).map((d) => (
        <Chip key={d} label={label(d)} selected={day === d} onPress={() => onDay(d)} />
      ))}
    </ScrollView>
  );
}

/** Start times as chips, by part of the day. */
export function TimeChips<T extends { start: string }>({ slots, selected, onPick }: { slots: T[]; selected: string | null; onPick: (slot: T) => void }) {
  const lang = currentLang();
  return (
    <>
      {groupSlots(slots).map((g) => (
        <View key={g.part} style={{ gap: space.sm }}>
          <Txt variant="small" muted heading>{t(`booking.part.${g.part}`)}</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            {g.slots.map((s) => (
              <Chip key={s.start} label={formatTime(s.start, lang)} selected={selected === s.start} onPress={() => onPick(s)} />
            ))}
          </View>
        </View>
      ))}
    </>
  );
}

/** A day chip, then a time from that day's free slots (for a home visit, slots that leave room for the travel). */
export function TimeStep({ business, service, gender, staffId, atHome, day, slot, notice, onDay, onSlot, onSlotStale, onContinue }: {
  business: BusinessDetail;
  service: Service;
  gender: Gender;
  staffId: string | 'any';
  atHome: boolean;
  day: string | null;
  slot: Slot | null;
  notice: AppErrorCode | null;
  onDay: (day: string) => void;
  onSlot: (slot: Slot) => void;
  /** The chosen slot is not among the loaded free slots any more. */
  onSlotStale: () => void;
  onContinue: () => void;
}) {
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const rest = { serviceId: service.id, gender, ...(staffId === 'any' ? null : { staffId }), ...(atHome ? { atHome: true } : null) };
  const slots = useSlots(day ? { ...rest, day } : null);

  // With no day chosen, open on the first day that has a free time (the results stay cached for the day's own query).
  const backend = useBackend();
  const queryClient = useQueryClient();
  const now = useClock()();
  const { probing } = useFirstFreeDay({
    days: dayChips(now, business.maxDaysAhead),
    day,
    enabled: true,
    key: JSON.stringify(rest),
    probe: async (d) => (await queryClient.fetchQuery(slotsQuery(backend, { ...rest, day: d }))).length,
    onFound: onDay,
  });

  // Only a slot from the list as loaded now can be kept or continued with.
  const listed = slot !== null && slots.data !== undefined && slots.data.some((s) => s.start === slot.start);
  const stale = slot !== null && slots.data !== undefined && !listed;
  useEffect(() => {
    if (stale) onSlotStale();
  }, [stale, onSlotStale]);

  return (
    <View style={{ gap: space.lg }}>
      {notice ? <Notice text={t(`errors.${notice}`)} /> : null}

      <DayChips maxDaysAhead={business.maxDaysAhead} day={day} onDay={onDay} />

      {day === null ? (
        probing ? <Loading /> : <Txt muted>{t('booking.pickDay')}</Txt>
      ) : (
        <>
          <Txt variant="heading">{dualDate(day, lang, hijriFirst)}</Txt>
          {slots.isPending ? (
            <Loading />
          ) : slots.isLoadingError ? (
            <ErrorState code={slots.error.code} onRetry={() => void slots.refetch()} />
          ) : slots.data.length === 0 ? (
            <EmptyState title={t('booking.noSlotsTitle')} hint={t('booking.noSlotsHint')} />
          ) : (
            <TimeChips slots={slots.data} selected={slot?.start ?? null} onPick={onSlot} />
          )}
        </>
      )}

      <Button label={t('booking.continue')} onPress={onContinue} disabled={!listed} />
    </View>
  );
}
