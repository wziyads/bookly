import { useRouter } from 'expo-router';

import { t } from '@/i18n';
import { countText } from '@/i18n/count';
import { useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** After an edit: how many upcoming bookings it left uncovered, with a way to see them. Nothing when none. */
export function AffectedNotice({ count }: { count: number | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (!count) return null;
  return (
    <Card style={{ borderColor: colors.danger }}>
      <Txt color={colors.danger}>{countText('bizEd.affected', count)}</Txt>
      <Button label={t('bizEd.showAffected')} variant="secondary" onPress={() => router.push({ pathname: '/calendar', params: { attention: '1' } })} />
    </Card>
  );
}
