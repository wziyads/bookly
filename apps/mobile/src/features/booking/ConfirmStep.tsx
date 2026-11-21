import { View } from 'react-native';

import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import type { AppErrorCode } from '@/lib/errors';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, Field, Txt } from '@/theme/ui';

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
  const { colors } = useTheme();
  const lang = currentLang();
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
        <Txt variant="small" muted>
          {t('booking.counter', { count: localDigits(String(notes.length), lang), max: localDigits(String(NOTES_MAX), lang) })}
        </Txt>
      </View>
      {error ? (
        <Card style={{ borderColor: colors.danger }}>
          <Txt color={colors.danger}>{t(`errors.${error}`, { defaultValue: t('errors.unknown') })}</Txt>
          {error === 'network' ? <Button label={t('common.retry')} variant="secondary" onPress={onConfirm} loading={loading} /> : null}
        </Card>
      ) : null}
      <Button label={t('booking.confirm')} onPress={onConfirm} loading={loading} />
    </View>
  );
}
