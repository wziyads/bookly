import { useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useMyBookings } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { space } from '@/theme/tokens';
import { EmptyState, ErrorState, Loading, Screen, Segmented } from '@/theme/ui';

import { BookingRow, GroupRow } from './BookingRow';
import { byGroup, itemKey } from './groups';
import { SignInPrompt } from './SignInPrompt';

function List() {
  const [upcoming, setUpcoming] = useState(true);
  const up = useMyBookings(true);
  const past = useMyBookings(false);
  const query = upcoming ? up : past;
  const [refreshing, setRefreshing] = useState(false);
  // Pulling down refreshes both lists, so a booking that moved between them shows up in the right one.
  const refresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([up.refetch(), past.refetch()]);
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
      {query.isPending ? (
        <Loading />
      ) : query.isError ? (
        <ErrorState code={query.error.code} onRetry={() => void query.refetch()} />
      ) : (
        <FlatList
          testID="bookings-list"
          data={byGroup(query.data)}
          keyExtractor={itemKey}
          renderItem={({ item }) => (item.kind === 'single' ? <BookingRow booking={item.booking} /> : <GroupRow rows={item.rows} />)}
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
