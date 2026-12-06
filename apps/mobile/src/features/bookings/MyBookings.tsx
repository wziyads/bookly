import { useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '@/i18n';
import type { MyBooking, VenueBooking } from '@/data/types';
import { VenueBookingRow } from '@/features/venue/VenueBookingRow';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { useMyBookings, useMyPastBookings, useMyPastVenueBookings, useMyVenueBookings, useMyWaiting } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { Button, EmptyState, ErrorState, Loading, Screen, Segmented } from '@/theme/ui';

import { BookingRow, GroupRow } from './BookingRow';
import { byGroup, itemKey, type BookingItem } from './groups';
import { holdPast } from './pastPages';
import { SignInPrompt } from './SignInPrompt';
import { WaitingDays } from './WaitingDays';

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

/**
 * A group is one unit. The lists split by each row's end, so a group whose first people are done would be in both: it
 * stays upcoming while anyone in it is still to come (its done rows join it there, by start) and is past once all are done.
 * The past list loads in pages, so `holdPast` keeps a group back until all its people are loaded.
 */
function splitGroups(up: MyBooking[], past: MyBooking[]): { up: MyBooking[]; past: MyBooking[] } {
  const live = new Set(up.flatMap((b) => (b.groupId ? [b.groupId] : [])));
  const held = (b: MyBooking) => b.groupId !== null && live.has(b.groupId);
  const moved = past.filter(held);
  if (moved.length === 0) return { up, past };
  return { up: [...up, ...moved].sort((a, b) => Date.parse(a.start) - Date.parse(b.start)), past: past.filter((b) => !held(b)) };
}

function List() {
  const [upcoming, setUpcoming] = useState(true);
  const up = useMyBookings(true);
  const past = useMyPastBookings();
  // A group's rows can be in both lists, so each waits for the other (rows never jump between them); if the other fails,
  // this one shows what it has.
  const other = upcoming ? past : up;
  // Venue bookings (0041) join the list; their failure (a project without venues) never hides the other bookings.
  const venueUp = useMyVenueBookings(true);
  const venuePast = useMyPastVenueBookings();
  const venue = upcoming ? venueUp : venuePast;
  // The days waited for (0069) sit above the upcoming bookings. They never hold the list back, and their failure is not shown.
  const gate = useBackend().capabilities.waiting;
  const waiting = useMyWaiting(gate);
  const [refreshing, setRefreshing] = useState(false);
  // Pulling down refreshes both lists, so a booking that moved between them shows up in the right one.
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([up.refetch(), past.refetch(), venueUp.refetch(), venuePast.refetch(), ...(gate ? [waiting.refetch()] : [])]);
    } finally {
      setRefreshing(false);
    }
  };
  const query = upcoming ? up : past;
  // A failed next page keeps the loaded list on screen; its error shows under it, with a retry.
  const failed = upcoming ? up.isLoadingError : past.isLoadingError;
  const pastRows = (past.data?.pages ?? []).flat();
  const split = splitGroups(up.data ?? [], pastRows);
  const held = holdPast(
    { rows: split.past, more: past.hasNextPage },
    // A venue list that failed to load holds nothing back and is never fetched from here (a project without venues).
    venuePast.isError && !venuePast.data ? { rows: [], more: false } : { rows: (venuePast.data?.pages ?? []).flat(), more: venuePast.hasNextPage },
  );
  const pastFailed = past.isFetchNextPageError || venuePast.isFetchNextPageError;
  const fetchMore = () => {
    if (held.fetch.ordinary) void past.fetchNextPage();
    if (held.fetch.venue) void venuePast.fetchNextPage();
  };
  const retryMore = () => {
    if (past.isFetchNextPageError) void past.fetchNextPage();
    if (venuePast.isFetchNextPageError) void venuePast.fetchNextPage();
  };
  const footer = upcoming ? null : pastFailed ? (
    <ErrorState code={(past.isFetchNextPageError ? past.error?.code : venuePast.error?.code) ?? 'unknown'} onRetry={retryMore} />
  ) : held.fetch.ordinary || held.fetch.venue ? (
    <Button label={t('bookings.more')} onPress={fetchMore} loading={past.isFetchingNextPage || venuePast.isFetchingNextPage} variant="secondary" />
  ) : null;
  const items: ListItem[] = upcoming ? merge(byGroup(split.up), venueUp.data ?? [], true) : merge(byGroup(held.rows), held.venue, false);
  return (
    <Screen>
      <Banner title={t('bookings.title')} />
      <Segmented<'up' | 'past'>
        options={[{ value: 'up', label: t('bookings.upcoming') }, { value: 'past', label: t('bookings.past') }]}
        value={upcoming ? 'up' : 'past'}
        onChange={(v) => setUpcoming(v === 'up')}
      />
      {query.isPending || other.isPending || venue.isPending ? (
        <Loading />
      ) : failed && query.error ? (
        <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList<ListItem>
          testID="bookings-list"
          data={items}
          keyExtractor={(item) => (item.kind === 'venue' ? `venue-${item.booking.id}` : itemKey(item))}
          renderItem={({ item }) => (item.kind === 'venue' ? <VenueBookingRow booking={item.booking} />
            : item.kind === 'single' ? <BookingRow booking={item.booking} /> : <GroupRow rows={item.rows} />)}
          contentContainerStyle={{ gap: space.md, flexGrow: 1 }}
          refreshing={refreshing}
          onRefresh={() => void refresh()}
          ListHeaderComponent={upcoming && waiting.data && waiting.data.length > 0 ? <WaitingDays rows={waiting.data} bookingsBelow={items.length > 0} /> : undefined}
          ListFooterComponent={footer ?? undefined}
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
