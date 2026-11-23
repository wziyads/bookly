import { useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '@/i18n';
import type { VenueBooking } from '@/data/types';
import { VenueBookingRow } from '@/features/venue/VenueBookingRow';
import { useAuth } from '@/state/AuthProvider';
import { useMyBookings, useMyVenueBookings } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { EmptyState, ErrorState, Loading, Screen, Segmented } from '@/theme/ui';

import { BookingRow, GroupRow } from './BookingRow';
import { byGroup, itemKey, type BookingItem } from './groups';
import { SignInPrompt } from './SignInPrompt';

/** A list item: a booking, a group, or a venue booking. */
type ListItem = BookingItem | { kind: 'venue'; booking: VenueBooking };
const startOf = (i: ListItem) => Date.parse(i.kind === 'group' ? i.rows[0].start : i.booking.start);
/** Venue bookings among the others by start: soonest first for upcoming, latest first for past (each list already is). */
function merge(items: BookingItem[], venue: VenueBooking[], upcoming: boolean): ListItem[] {
  const out: ListItem[] = [];
  const v: ListItem[] = venue.map((booking) => ({ kind: 'venue', booking }));
  let i = 0;
  let j = 0;
  const before = (a: ListItem, b: ListItem) => (upcoming ? startOf(a) <= startOf(b) : startOf(a) >= startOf(b));
  while (i < items.length || j < v.length) {
    if (j >= v.length || (i < items.length && before(items[i], v[j]))) out.push(items[i++]);
    else out.push(v[j++]);
  }
  return out;
}

function List() {
  const [upcoming, setUpcoming] = useState(true);
  const up = useMyBookings(true);
  const past = useMyBookings(false);
  const query = upcoming ? up : past;
  // Venue bookings (0041) join the list; their failure (a project without venues) never hides the other bookings.
  const venueUp = useMyVenueBookings(true);
  const venuePast = useMyVenueBookings(false);
  const venue = upcoming ? venueUp : venuePast;
  const [refreshing, setRefreshing] = useState(false);
  // Pulling down refreshes both lists, so a booking that moved between them shows up in the right one.
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([up.refetch(), past.refetch(), venueUp.refetch(), venuePast.refetch()]);
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Screen>
      <Banner title={t('bookings.title')} />
      <Segmented<'up' | 'past'>
        options={[{ value: 'up', label: t('bookings.upcoming') }, { value: 'past', label: t('bookings.past') }]}
        value={upcoming ? 'up' : 'past'}
        onChange={(v) => setUpcoming(v === 'up')}
      />
      {query.isPending || venue.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList<ListItem>
          testID="bookings-list"
          data={merge(byGroup(query.data), venue.data ?? [], upcoming)}
          keyExtractor={(item) => (item.kind === 'venue' ? `venue-${item.booking.id}` : itemKey(item))}
          renderItem={({ item }) => (item.kind === 'venue' ? <VenueBookingRow booking={item.booking} />
            : item.kind === 'single' ? <BookingRow booking={item.booking} /> : <GroupRow rows={item.rows} />)}
          contentContainerStyle={{ gap: space.md, flexGrow: 1 }}
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          ListEmptyComponent={
            <EmptyState
              title={t(upcoming ? 'bookings.emptyUpcomingTitle' : 'bookings.emptyPastTitle')}
              hint={t(upcoming ? 'bookings.emptyUpcomingHint' : 'bookings.emptyPastHint')}
            />
          }
        />
      )}
    </Screen>
  );
}

/** The My bookings tab: upcoming and past lists for a signed-in customer, a sign-in prompt otherwise. */
export function MyBookings() {
  const { status } = useAuth();
  if (status === 'loading') return <Loading />;
  if (status !== 'ready') return <SignInPrompt returnTo="/bookings" title={t('bookings.title')} />;
  return <List />;
}
