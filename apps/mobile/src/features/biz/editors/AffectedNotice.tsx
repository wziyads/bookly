import { useRouter } from 'expo-router';

import { currentLang, t } from '@/i18n';
import { localDigits } from '@/lib/digits';
import { useTheme } from '@/theme/tokens';
import { Button, Card, Txt } from '@/theme/ui';

/** After an edit: how many upcoming bookings it left uncovered, with a way to see them. Nothing when none. */
export function AffectedNotice({ count }: { count: number | null }) {
  const router = useRouter();
  const { colors } = useTheme();
  if (!count) return null;
  return (
    <Card style={{ borderColor: colors.danger }}>
      <Txt color={colors.danger}>{count === 1 ? t('bizEd.affectedOne') : t('bizEd.affectedMany', { count: localDigits(String(count), currentLang()) })}</Txt>
      <Button label={t('bizEd.showAffected')} variant="secondary" onPress={() => router.push({ pathname: '/calendar', params: { attention: '1' } })} />
    </Card>
  );
}
