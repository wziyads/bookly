import { router } from 'expo-router';
import { View } from 'react-native';

import { t } from '@/i18n';
import type { AppErrorCode } from '@/lib/errors';
import { Icon } from '@/theme/Icon';
import { space, useTheme } from '@/theme/tokens';
import { Button, Field, Txt } from '@/theme/ui';

import { Counter, Notice } from '@/features/booking/parts';
import { NOTES_MAX } from '@/features/booking/rules';

import { groupErrorText } from './rules';
import { GroupSummary, type GroupSummaryData } from './GroupSummary';

/** Step 4: the summary, optional notes and the one button that books the whole group. */
export function GroupConfirm({ summary, notes, onNotes, loading, error, onConfirm }: {
  summary: GroupSummaryData;
  notes: string;
  onNotes: (notes: string) => void;
  loading: boolean;
  error: AppErrorCode | null;
  onConfirm: () => void;
}) {
  return (
    <View style={{ gap: space.lg }}>
      <GroupSummary data={summary} />
      <View style={{ gap: space.xs }}>
        <Field
          label={t('booking.notes')}
          value={notes}
          onChangeText={onNotes}
          maxLength={NOTES_MAX}
          multiline
          style={{ minHeight: 88, textAlignVertical: 'top', paddingVertical: space.sm }}
        />
        <Counter count={notes.length} max={NOTES_MAX} />
      </View>
      {error ? (
        <Notice text={groupErrorText(error)}>
          {error === 'network' ? <Button label={t('common.retry')} variant="secondary" onPress={onConfirm} loading={loading} /> : null}
        </Notice>
      ) : null}
      <Button label={t('group.confirm')} onPress={onConfirm} loading={loading} />
    </View>
  );
}

/** Shown in place of the steps once booked; `earlier`: a lost earlier request was booked, at its own time. */
export function GroupDone({ summary, earlier }: { summary: GroupSummaryData; earlier: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.lg }}>
      <View style={{ alignItems: 'center', gap: space.sm, paddingVertical: space.lg }}>
        <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={36} color={colors.onPrimary} />
        </View>
        <Txt variant="title" heading style={{ textAlign: 'center' }}>{t('group.doneTitle')}</Txt>
        <Txt muted style={{ textAlign: 'center' }}>{t('group.doneHint')}</Txt>
      </View>
      {earlier ? <Notice tone="info" text={t('booking.earlierBooked')} /> : null}
      <GroupSummary data={summary} />
      <Button label={t('booking.viewBookings')} onPress={() => router.replace('/bookings')} />
      <Button label={t('booking.backHome')} variant="secondary" onPress={() => router.replace('/')} />
    </View>
  );
}
