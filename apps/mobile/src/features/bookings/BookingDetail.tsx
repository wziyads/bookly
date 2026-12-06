import { router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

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
  // A group: every person, from both lists (one may have ended while another is still to come).
  const all = found?.groupId ? [...(upcoming.data ?? []), ...pastRows].filter((b) => b.groupId === found.groupId) : [];
  const people = all.filter((b, i) => all.findIndex((x) => x.id === b.id) === i)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start) || a.id.localeCompare(b.id));
  // Done looking: the booking is found and, for a group, so is everyone in it (a null size counts as complete).
  const complete = !!found && (!found.groupId || found.groupSize == null || people.length >= found.groupSize);
  const needMore = !complete && past.hasNextPage && !past.isError;
  const { fetchNextPage, isFetchingNextPage, isFetching } = past;
  const pageCount = past.data?.pages.length ?? 0;
  useEffect(() => {
    // Older pages, one at a time, until it is found. A failed page sets isError, so it is not asked again until retry.
    if (needMore && !isFetching) void fetchNextPage({ cancelRefetch: false });
    // isFetching: a refetch in flight would swallow the call (cancelRefetch: false joins it), so ask again when it ends. pageCount: a page that lands ends the fetch, and the next one follows even if no render saw it in flight.
  }, [needMore, isFetching, pageCount, fetchNextPage]);
  if (found && complete) return found.groupId ? <GroupBookingBody rows={people} /> : <BookingBody booking={found} />;
  if (upcoming.isPending || past.isPending || needMore || isFetchingNextPage) return <Loading />;
  const failed = upcoming.isError ? upcoming : past.isError ? past : null;
  if (failed?.isError) {
    return (
      <ErrorState
        code={failed.error.code}
        onRetry={() => void (failed === past && past.isFetchNextPageError ? past.fetchNextPage() : Promise.all([upcoming.refetch(), past.refetch()]))}
      />
    );
  }
  if (found) return <GroupBookingBody rows={people} />; // pages ran out with people missing: show who there is
  return (
    <Screen>
      <EmptyState title={t('bookings.notFoundTitle')} hint={t('bookings.notFoundHint')} />
      <Button label={t('bookings.toMyBookings')} onPress={() => router.replace('/bookings')} />
    </Screen>
  );
}

/**
 * One booking, found by id among the customer's upcoming and past bookings. A booking older than the loaded past pages
 * (a notification can open any) is looked for page by page, and a group until all its people are loaded.
 */
export function BookingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status } = useAuth();
  const bookingId = String(id ?? '');
  if (status === 'loading') return <Loading />;
  if (status !== 'ready') return <SignInPrompt returnTo={`/booking/${bookingId}`} title={t('bookings.detailTitle')} />;
  return <Lookup id={bookingId} />;
}
