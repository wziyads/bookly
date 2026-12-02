import { router, useLocalSearchParams } from 'expo-router';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useMyBookings, useMyPastBookings } from '@/state/queries';
import { Button, EmptyState, ErrorState, Loading, Screen } from '@/theme/ui';

import { BookingBody } from './BookingBody';
import { GroupBookingBody } from './GroupBookingBody';
import { SignInPrompt } from './SignInPrompt';

function Lookup({ id }: { id: string }) {
  const upcoming = useMyBookings(true);
  const past = useMyPastBookings();
  const pastRows = (past.data?.pages ?? []).flat();
  const found = upcoming.data?.find((b) => b.id === id) ?? pastRows.find((b) => b.id === id);
  if (found?.groupId) {
    // A group: every person, from both lists (one may have ended while another is still to come).
    if (upcoming.isPending || past.isPending) return <Loading />;
    const all = [...(upcoming.data ?? []), ...pastRows].filter((b) => b.groupId === found.groupId);
    const rows = all.filter((b, i) => all.findIndex((x) => x.id === b.id) === i)
      .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
    return <GroupBookingBody rows={rows} />;
  }
  if (found) return <BookingBody booking={found} />;
  if (upcoming.isPending || past.isPending) return <Loading />;
  const failed = upcoming.isError ? upcoming : past.isError ? past : null;
  if (failed?.isError) {
    return (
      <ErrorState
        code={failed.error.code}
        onRetry={() => void Promise.all([upcoming.refetch(), past.refetch()])}
      />
    );
  }
  return (
    <Screen>
      <EmptyState title={t('bookings.notFoundTitle')} hint={t('bookings.notFoundHint')} />
      <Button label={t('bookings.toMyBookings')} onPress={() => router.replace('/bookings')} />
    </Screen>
  );
}

/** One booking, found by id among the customer's upcoming and past bookings. */
export function BookingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status } = useAuth();
  const bookingId = String(id ?? '');
  if (status === 'loading') return <Loading />;
  if (status !== 'ready') return <SignInPrompt returnTo={`/booking/${bookingId}`} title={t('bookings.detailTitle')} />;
  return <Lookup id={bookingId} />;
}
