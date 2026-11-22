import { useRouter } from 'expo-router';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { Button, Card, Txt } from '@/theme/ui';

/** Profile's way into the admin panel, shown to admins only. */
export function AdminEntry() {
  const router = useRouter();
  const { status, profile } = useAuth();
  if (status !== 'ready' || !profile?.isAdmin) return null;
  return (
    <Card>
      <Txt variant="heading">{t('admin.entry')}</Txt>
      <Txt muted>{t('admin.entryHint')}</Txt>
      <Button label={t('admin.entry')} variant="secondary" onPress={() => router.push('/admin')} />
    </Card>
  );
}
