import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useRequireAuth } from '@/state/useRequireAuth';
import { Button, EmptyState, Loading, Screen, Txt } from '@/theme/ui';

/** Placeholder: the booking list arrives with the my-bookings task. */
export function MyBookingsTab() {
  const { status } = useAuth();
  const requireAuth = useRequireAuth();
  if (status === 'loading') return <Loading />;
  return (
    <Screen>
      <Txt variant="title">{t('bookings.title')}</Txt>
      {status !== 'ready' ? (
        <>
          <EmptyState title={t('bookings.signInPrompt')} />
          <Button label={t('bookings.signIn')} onPress={() => requireAuth('/bookings')} />
        </>
      ) : null}
    </Screen>
  );
}
