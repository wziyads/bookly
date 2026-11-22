import { useEffect } from 'react';
import { View } from 'react-native';

import type { BusinessDetail, GroupQuery } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { dualDate } from '@/lib/dates';
import type { AppErrorCode } from '@/lib/errors';
import { useAuth } from '@/state/AuthProvider';
import { useGroupSlots } from '@/state/queries';
import { space } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Txt } from '@/theme/ui';

import { Notice } from '@/features/booking/parts';
import { DayChips, TimeChips } from '@/features/booking/TimeStep';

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
        <Txt muted>{t('booking.pickDay')}</Txt>
      ) : (
        <>
          <Txt variant="heading">{dualDate(day, lang, hijriFirst)}</Txt>
          {starts.isPending ? (
            <Loading />
          ) : starts.isError ? (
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
