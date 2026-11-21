import { useRouter } from 'expo-router';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { Button, EmptyState, Loading, Screen, Txt } from '@/theme/ui';

/** Placeholder: the booking list arrives with the my-bookings task. */
export function MyBookingsTab() {
  const { status } = useAuth();
  const router = useRouter();
  if (status === 'loading') return <Loading />;
  return (
    <Screen>
      <Txt variant="title">{t('bookings.title')}</Txt>
      {status === 'signedOut' ? (
        <>
          <EmptyState title={t('bookings.signInPrompt')} />
          <Button label={t('bookings.signIn')} onPress={() => router.push('/(auth)/sign-in?returnTo=%2Fbookings')} />
        </>
      ) : null}
    </Screen>
  );
}
