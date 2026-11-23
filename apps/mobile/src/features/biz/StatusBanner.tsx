import type { BusinessStatus } from '@/data/bizTypes';
import { t } from '@/i18n';
import { useTheme } from '@/theme/tokens';
import { Card, Txt } from '@/theme/ui';

/** Why customers cannot see the business yet; nothing once it is approved. */
export function StatusBanner({ status }: { status: BusinessStatus }) {
  const { colors } = useTheme();
  if (status === 'approved') return null;
  return (
    <Card style={{ borderColor: colors.accent }}>
      <Txt color={colors.accent}>{status === 'pending' ? t('biz.pending') : t('biz.notListed')}</Txt>
    </Card>
  );
}
