import type { BusinessStatus } from '@/data/bizTypes';
import { t } from '@/i18n';
import { useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

/** Why customers cannot see the business yet, with the admin's reason when there is one; nothing once approved. */
export function StatusBanner({ status, note = '' }: { status: BusinessStatus; note?: string }) {
  const { colors } = useTheme();
  if (status === 'approved') return null;
  const headline = status === 'pending' ? t('biz.pending') : status === 'rejected' ? t('biz.rejected') : t('biz.suspended');
  return (
    <Card style={{ borderColor: colors.accent }}>
      <Txt color={colors.accent}>{headline}</Txt>
      {status !== 'pending' && note.trim() ? <Txt>{t('biz.reason', { note: note.trim() })}</Txt> : null}
    </Card>
  );
}
