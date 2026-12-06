import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import type { Gender, VenueBooking } from '@/data/types';
import { currentLang, t } from '@/i18n';
import { errorText } from '@/i18n/errorText';
import { listText } from '@/i18n/listText';
import { dualDate, riyadhDay } from '@/lib/dates';
import { toAppError } from '@/lib/errors';
import { hoursPhrase } from '@/lib/hoursPhrase';
import { localName } from '@/lib/names';
import { useOpenLink } from '@/lib/useOpenLink';
import { useAuth } from '@/state/AuthProvider';
import { useClock } from '@/state/clock';
import { useCancelVenueBooking, useMyPastVenueBookings, useMyVenueBookings, useVenueTermsVersion } from '@/state/queries';
import { ConfirmDialog } from '@/theme/ConfirmDialog';
import { space, useTheme } from '@/theme/tokens';
import { Button, Card, EmptyState, ErrorState, ErrorText, Loading, Screen, Txt } from '@/theme/ui';

import { Notice } from '@/features/booking/parts';
import { SignInPrompt } from '@/features/bookings/SignInPrompt';
import { FreeCancelLine } from '@/features/bookings/CancelBooking';
import { StatusBadge } from '@/features/bookings/StatusBadge';

import { Fact, PriceLines, TermsText } from './parts';
import { venuePassed } from './VenueBookingRow';
import { guestsText, isoEndsNextDay, isoRange, placeVars, sectionText, termsVersionText } from './venueText';

/** The sections a booking holds, from its price lines (men's first). */
export const bookedSections = (b: Pick<VenueBooking, 'priceLines'>): Gender[] =>
  b.priceLines.flatMap((l) => (l.type === 'section' ? [l.gender] : [])).sort((a) => (a === 'male' ? -1 : 1));

function Body({ booking: b }: { booking: VenueBooking }) {
  const { colors } = useTheme();
  const lang = currentLang();
  const hijriFirst = useAuth().profile?.hijriFirst ?? true;
  const now = useClock();
  const cancel = useCancelVenueBooking();
  const { open: openLink, failed: callFailed } = useOpenLink();
  const [cancelled, setCancelled] = useState<boolean | null>(null); // the late flag of a cancellation made here
  const [dialog, setDialog] = useState(false);
  const [retryNote, setRetryNote] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = useRef(false);
  // The text of the version accepted (venue_terms by id); when it cannot be read, the version and date are shown alone.
  const accepted = useVenueTermsVersion(b.termsId);
  const place = placeVars(b.venueType);

  const status = cancelled !== null && b.status === 'confirmed' ? 'cancelled_by_customer' : b.status;
  const passed = venuePassed({ status, start: b.start }, now());
  const canCancel = status === 'confirmed' && now().getTime() < Date.parse(b.start);
  const late = Date.parse(b.start) - now().getTime() < b.cancelFreeHours * 3_600_000;
  const hours = hoursPhrase(b.cancelFreeHours, lang);

  const confirm = async () => {
    if (busy.current) return;
    busy.current = true;
    setRetryNote(null);
    try {
      await cancel.mutateAsync(b.id);
      setDialog(false);
      setCancelled(late);
      setNotice(t(late ? 'venue.lateCancelled' : 'venue.cancelled'));
    } catch (e) {
      if (toAppError(e).code === 'network') setRetryNote(errorText(e));
      else {
        setDialog(false);
        setNotice(errorText(e));
      }
    } finally {
      busy.current = false;
    }
  };

  return (
    <Screen scroll>
      <Button label={t('bookings.back')} variant="secondary" onPress={() => (router.canGoBack() ? router.back() : router.replace('/bookings'))} />
      <Txt variant="title" heading>{t('venue.detailTitle', place)}</Txt>
      <StatusBadge status={status} passed={passed} />
      <Card style={{ gap: space.md }}>
        <Fact label={t('venue.summary.venue', place)} value={localName(b.businessNameAr, b.businessNameEn, lang)} />
        <Fact label={t('venue.summary.session')} value={localName(b.sessionNameAr, b.sessionNameEn, lang)} />
        <View style={{ gap: 2 }}>
          <Txt variant="small" muted>{t('venue.summary.date')}</Txt>
          <Txt>{dualDate(b.day, lang, hijriFirst)}</Txt>
          <Txt>{isoRange(b.start, b.end)}</Txt>
          {isoEndsNextDay(b.start, b.end) ? <Txt variant="small" color={colors.accent}>{t('venue.nextDay')}</Txt> : null}
        </View>
        <Fact label={t('venue.summary.sections')} value={listText(bookedSections(b).map(sectionText))} />
        <Fact label={t('venue.summary.guests')} value={guestsText(b.guests)} />
        {b.notes ? <Fact label={t('bookings.notes')} value={b.notes} /> : null}
        <PriceLines lines={b.priceLines} total={b.total} />
        <Txt variant="heading" color={colors.accent}>{t('venue.payAtVenue', place)}</Txt>
        <Fact label={t('venue.summary.terms')} value={b.termsVersion !== null && b.termsAcceptedAt
          ? t('venue.termsAccepted', { version: termsVersionText(b.termsVersion), date: dualDate(riyadhDay(new Date(b.termsAcceptedAt)), lang, hijriFirst) })
          : t('venue.noTermsAccepted', place)} />
        {accepted.data ? <TermsText body={accepted.data.body} /> : null}
      </Card>
      {notice ? <Notice tone="info" text={notice} /> : null}
      {canCancel ? (
        <>
          <FreeCancelLine from={b.start} hours={b.cancelFreeHours} ns="venue" />
          <Txt variant="small" muted>{t('venue.cancelFree', { hours })}</Txt>
          <Button label={t('venue.cancel')} variant="danger" onPress={() => { setNotice(null); setRetryNote(null); setDialog(true); }} />
        </>
      ) : null}
      <ConfirmDialog visible={dialog} destructive title={t('venue.cancelTitle', place)} confirmLabel={t('venue.cancelConfirm')} cancelLabel={t('venue.cancelKeep')}
        loading={cancel.isPending} onConfirm={() => void confirm()} onCancel={() => setDialog(false)}>
        <Txt>{t('venue.cancelBody', place)}</Txt>
        <Txt>{t('venue.cancelFree', { hours })}</Txt>
        {late ? <Txt color={colors.accent}>{t('venue.lateCancel', { hours, ...place })}</Txt> : null}
        {retryNote ? <ErrorText text={retryNote} /> : null}
      </ConfirmDialog>
      {b.businessPhone ? <Button label={t('venue.call', place)} variant="secondary" onPress={() => openLink(`tel:${b.businessPhone}`)} /> : null}
      {callFailed ? <ErrorText text={t('bookings.callFailed')} /> : null}
      <Button label={t('venue.viewVenue', place)} variant="secondary" onPress={() => router.push(`/business/${b.businessId}`)} />
    </Screen>
  );
}

function Lookup({ id }: { id: string }) {
  const upcoming = useMyVenueBookings(true);
  const past = useMyPastVenueBookings();
  const found = upcoming.data?.find((b) => b.id === id) ?? (past.data?.pages ?? []).flat().find((b) => b.id === id);
  const needMore = !found && past.hasNextPage && !past.isError;
  const { fetchNextPage, isFetchingNextPage, isFetching } = past;
  const pageCount = past.data?.pages.length ?? 0;
  useEffect(() => {
    // Older pages, one at a time, until it is found. A failed page sets isError, so it is not asked again until retry.
    if (needMore && !isFetching) void fetchNextPage({ cancelRefetch: false });
    // isFetching: a refetch in flight would swallow the call (cancelRefetch: false joins it), so ask again when it ends. pageCount: a page that lands ends the fetch, and the next one follows even if no render saw it in flight.
  }, [needMore, isFetching, pageCount, fetchNextPage]);
  if (found) return <Body booking={found} />;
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
  return (
    <Screen>
      <EmptyState title={t('venue.notFoundTitle')} hint={t('venue.notFoundHint')} />
      <Button label={t('bookings.toMyBookings')} onPress={() => router.replace('/bookings')} />
    </Screen>
  );
}

/** Route /venue-booking/[id] (notifications open it): one of the customer's venue bookings, looked for in older past pages until found. */
export function VenueBookingDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { status } = useAuth();
  const bookingId = String(id ?? '');
  if (status === 'loading') return <Loading />;
  if (status !== 'ready') return <SignInPrompt returnTo={`/venue-booking/${bookingId}`} title={t('venue.detailTitle', placeVars(null))} />;
  return <Lookup id={bookingId} />;
}
