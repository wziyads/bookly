import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { View } from 'react-native';

import type { BusinessDetail, GroupQuery } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dayChips, dualDate } from '@/lib/dates';
import type { AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useClock } from '@/state/clock';
import { groupSlotsQuery, useGroupSlots } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Txt } from '@/theme/ui';

import { Notice } from '@/features/booking/parts';
import { DayChips, TimeChips } from '@/features/booking/TimeStep';
import { useFirstFreeDay } from '@/features/booking/useFirstFreeDay';

import { groupErrorText } from './rules';

/** Step 3: a day, then a start where every person fits (the first person's start, one after another). */
export function GroupTimeStep({ business, query, day, start, notice, onDay, onStart, onStale, onContinue }: {
  business: BusinessDetail;
  /** Everything but the day; null while the people are not ready. */
  query: Omit<GroupQuery, 'day'> | null;
  day: string | null;
  start: string | null;
  notice: AppErrorCode | null;
  onDay: (day: string) => void;
  onStart: (start: string) => void;
  /** The chosen start is not among the loaded times any more. */
  onStale: () => void;
  onContinue: () => void;
}) {
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const starts = useGroupSlots(day && query ? { ...query, day } : null);

  // With no day chosen and the people ready, open on the first day where everyone fits (the results stay cached).
  const backend = useBackend();
  const queryClient = useQueryClient();
  const now = useClock()();
  const { probing } = useFirstFreeDay({
    days: dayChips(now, business.maxDaysAhead),
    day,
    enabled: query !== null,
    key: JSON.stringify(query),
    probe: async (d) => (query ? (await queryClient.fetchQuery(groupSlotsQuery(backend, { ...query, day: d }))).length : 0),
    onFound: onDay,
  });

  // Only a start from the list as loaded now can be kept or continued with.
  const listed = start !== null && starts.data !== undefined && starts.data.includes(start);
  const stale = start !== null && starts.data !== undefined && !listed;
  useEffect(() => {
    if (stale) onStale();
  }, [stale, onStale]);

  return (
    <View style={{ gap: space.lg }}>
      {notice ? <Notice text={groupErrorText(notice)} /> : null}
      <DayChips maxDaysAhead={business.maxDaysAhead} day={day} onDay={onDay} />
      {day === null ? (
        probing ? <Loading /> : <Txt muted>{t('booking.pickDay')}</Txt>
      ) : (
        <>
          <Txt variant="heading">{dualDate(day, lang, hijriFirst)}</Txt>
          {starts.isPending ? (
            <Loading />
          ) : starts.isLoadingError ? (
            <ErrorState code={starts.error.code} onRetry={() => void starts.refetch()} />
          ) : starts.data.length === 0 ? (
            <EmptyState title={t('group.noTimesTitle')} hint={t(query?.arrangement === 'together' ? 'group.noTimesTogether' : 'group.noTimesHint')} />
          ) : (
            <TimeChips slots={starts.data.map((s) => ({ start: s }))} selected={start} onPick={(s) => onStart(s.start)} />
          )}
        </>
      )}
      <Button label={t('booking.continue')} onPress={onContinue} disabled={!listed} />
    </View>
  );
}
