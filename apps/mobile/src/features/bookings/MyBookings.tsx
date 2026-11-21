import { useState } from 'react';
import { FlatList } from 'react-native';

import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useMyBookings } from '@/state/queries';
import { EmptyState, ErrorState, Loading, Screen, Segmented, Txt } from '@/theme/ui';

import { BookingRow } from './BookingRow';
import { SignInPrompt } from './SignInPrompt';

function List() {
  const [upcoming, setUpcoming] = useState(true);
  const query = useMyBookings(upcoming);
  return (
    <Screen>
      <Txt variant="title" heading>{t('bookings.title')}</Txt>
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
          data={query.data}
          keyExtractor={(b) => b.id}
          renderItem={({ item }) => <BookingRow booking={item} />}
          contentContainerStyle={{ gap: 12, flexGrow: 1 }}
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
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
