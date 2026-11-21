import { View } from 'react-native';

import { t } from '@/i18n';
import type { AppErrorCode } from '@/lib/errors';
import { space } from '@/theme/tokens';
import { Button, Field } from '@/theme/ui';

import { Counter, Notice } from './parts';

import { NOTES_MAX } from './rules';
import { Summary, type SummaryData } from './Summary';

/** Step 4: the summary, optional notes and the one button that books. */
export function ConfirmStep({ summary, notes, onNotes, loading, error, onConfirm }: {
  summary: SummaryData;
  notes: string;
  onNotes: (notes: string) => void;
  loading: boolean;
  error: AppErrorCode | null;
  onConfirm: () => void;
}) {
  return (
    <View style={{ gap: space.lg }}>
      <Summary data={summary} />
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
        <Notice text={t(`errors.${error}`, { defaultValue: t('errors.unknown') })}>
          {error === 'network' ? <Button label={t('common.retry')} variant="secondary" onPress={onConfirm} loading={loading} /> : null}
        </Notice>
      ) : null}
      <Button label={t('booking.confirm')} onPress={onConfirm} loading={loading} />
    </View>
  );
}
