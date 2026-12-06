import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef } from 'react';

import type { MyWaiting } from '@/data/types';
import { t } from '@/i18n';
import { useAuth } from '@/state/AuthProvider';
import { useBackend } from '@/state/BackendProvider';
import { getDraft, setDraft } from '@/state/draft';
import { useMyWaiting } from '@/state/queries';
import { Banner } from '@/theme/Banner';
import { Button, EmptyState, ErrorState, Loading, Screen } from '@/theme/ui';

import { SignInPrompt } from './SignInPrompt';

/**
 * Fills the service's draft with the waiting day's choices, as the customer had them (the day, the staff member, the place and
 * who), and clears the slot. What the draft already holds for the rest (the pet, the address, a guest's details) stays, but not
 * a guest of the other gender: that is someone else, and the times shown would not be the ones waited for.
 */
function fillDraft(w: MyWaiting) {
  const d = getDraft(w.serviceId);
  setDraft(w.serviceId, {
    day: w.day, slot: null, staffId: w.staffId ?? 'any', where: w.atHome ? 'home' : 'shop', who: w.forSelf ? 'me' : 'guest',
    ...(w.forSelf ? null : { guest: d.guest.gender === null || d.guest.gender === w.gender ? { ...d.guest, gender: w.gender } : { name: '', phone: '', gender: w.gender } }),
  });
}

function Lookup({ id }: { id: string }) {
  const gate = useBackend().capabilities.waiting;
  const waiting = useMyWaiting(gate);
  const found = waiting.data?.find((w) => w.id === id) ?? null;
  const done = useRef(false);
  // A refresh that failed still leaves the request as it was last known: good enough to open its day.
  const settled = !waiting.isFetching;
  useEffect(() => {
    if (!found || !settled || done.current) return;
    done.current = true;
    fillDraft(found);
    // Opens on the first step that still misses something, or on the times.
    router.replace(`/book/${found.serviceId}?businessId=${found.businessId}&step=confirm`);
  }, [found, settled]);
  if (gate && (waiting.isPending || waiting.isFetching)) return <Loading />;
  if (gate && waiting.isLoadingError) return <ErrorState code={waiting.error.code} onRetry={() => void waiting.refetch()} />;
  if (found) return <Loading />;
  return (
    <Screen>
      <Banner title={t('bookings.title')} />
      <EmptyState title={t('waiting.notFound')} />
      <Button label={t('tabs.bookings')} onPress={() => router.replace('/bookings')} />
    </Screen>
  );
}

/** Route /waiting/[id]: where a "a time opened" push and a waiting card lead. */
export function WaitingLink() {
  const params = useLocalSearchParams<{ id?: string }>();
  const id = (Array.isArray(params.id) ? params.id[0] : params.id) ?? '';
  const { status } = useAuth();
  if (status === 'loading') return <Loading />;
  if (status !== 'ready') return <SignInPrompt returnTo={`/waiting/${id}`} title={t('bookings.title')} />;
  return <Lookup id={id} />;
}
